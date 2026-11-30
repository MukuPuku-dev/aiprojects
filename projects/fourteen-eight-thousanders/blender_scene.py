"""Run inside Blender:  blender -b -P blender_scene.py -- <rank> <seconds> <aspect 4x5|16x9> <outdir>
Builds terrain from DEM, drapes Sentinel-2, snow-shades, fogs, flies the camera, renders PNG frames."""
import bpy, os, sys, math, numpy as np, mathutils
from mathutils import Vector
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
for _p in (BASE_DIR, os.getcwd(), bpy.path.abspath("//")):
    if _p and _p not in sys.path:
        sys.path.insert(0, _p)
from peaks import PEAKS
rank, secs, aspect, outdir = int(sys.argv[-4]), float(sys.argv[-3]), sys.argv[-2], sys.argv[-1]
name, lat, lon, h, yr, where, style = PEAKS[rank]
FPS = 24
Z = np.load(os.path.join(BASE_DIR, f"terrain/{rank}.npz")); dem, rgb, km = Z["dem"], Z["rgb"], float(Z["km"])
# Downsample 768x768 DEM -> 384x384 (4x lighter mesh, identical look from 6-14 km camera distance)
if dem.shape[0] > 400:
    dem = dem[::2, ::2]
N = dem.shape[0]; size = km * 1000.0; EXAG = 1.35          # slight vertical exaggeration reads better on camera

SAMPLES = int(os.environ.get("BLENDER_SAMPLES", "8"))
RES_SCALE = int(os.environ.get("BLENDER_RES_SCALE", "100"))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module="cycles")
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples = SAMPLES
sc.cycles.use_adaptive_sampling = False
sc.cycles.use_denoising = False
sc.cycles.max_bounces = 1
sc.cycles.diffuse_bounces = 1
sc.cycles.glossy_bounces = 0
sc.cycles.transmission_bounces = 0
sc.cycles.volume_bounces = 0
sc.cycles.transparent_max_bounces = 0
sc.cycles.caustics_reflective = False
sc.cycles.caustics_refractive = False
sc.render.use_persistent_data = True
prefs = bpy.context.preferences.addons["cycles"].preferences
gpu_found = False
for backend in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = backend
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type != "CPU"]
        if gpus:
            for d in prefs.devices:
                d.use = (d.type != "CPU")
            sc.cycles.device = "GPU"
            gpu_found = True
            print(f"[Cycles] Using {backend} GPU: {[d.name for d in gpus]}")
            break
    except Exception:
        pass
if not gpu_found:
    sc.cycles.device = "CPU"
    print("[Cycles] No CUDA/OptiX GPU detected, falling back to CPU.")

res = {"16x9": (1920, 1080), "4x5": (1080, 1350)}[aspect]
sc.render.resolution_x, sc.render.resolution_y = res
sc.render.resolution_percentage = RES_SCALE
sc.render.fps = FPS
sc.frame_start, sc.frame_end = 1, int(secs * FPS)
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 92
sc.render.filepath = f"{outdir}/f_"
sc.view_settings.view_transform = "AgX"

# ---- terrain mesh (vectorized numpy build — ~0.1s instead of 20s) ----
xs = (np.arange(N) / (N - 1) - .5) * size
X, Y = np.meshgrid(xs, xs[::-1])
Zm = np.nan_to_num(dem) * EXAG
verts = np.stack([X, Y, Zm], -1).reshape(-1, 3)
r_idx, c_idx = np.meshgrid(np.arange(N - 1), np.arange(N - 1), indexing="ij")
v0 = (r_idx * N + c_idx).ravel()
faces = np.stack([v0, v0 + 1, v0 + N + 1, v0 + N], axis=-1)
me = bpy.data.meshes.new("t"); me.from_pydata(verts.tolist(), [], faces.tolist()); me.update()
uv = me.uv_layers.new()
u = np.tile(np.linspace(0, 1, N, dtype=np.float32), N)
v = np.repeat(np.linspace(1, 0, N, dtype=np.float32), N)
loop_v = np.empty(len(me.loops), dtype=np.int32)
me.loops.foreach_get("vertex_index", loop_v)
uv_flat = np.empty(len(me.loops) * 2, dtype=np.float32)
uv_flat[0::2] = u[loop_v]
uv_flat[1::2] = v[loop_v]
uv.data.foreach_set("uv", uv_flat)
me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
ob = bpy.data.objects.new("terrain", me); sc.collection.objects.link(ob)

# ---- material: satellite colour + height/slope snow + fast atmospheric depth mist ----
img = bpy.data.images.new("s2", rgb.shape[1], rgb.shape[0], alpha=False)
px = np.ones((rgb.shape[0], rgb.shape[1], 4), "float32"); px[..., :3] = (rgb[::-1] / 255.0) ** 2.2 * 1.1
img.pixels.foreach_set(px.ravel()); img.pack()
m = bpy.data.materials.new("m"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img
geo = nt.nodes.new("ShaderNodeNewGeometry"); pos = nt.nodes.new("ShaderNodeSeparateXYZ")
nt.links.new(geo.outputs["Position"], pos.inputs[0])
hramp = nt.nodes.new("ShaderNodeMapRange"); hramp.inputs[1].default_value = 5000*EXAG; hramp.inputs[2].default_value = 6200*EXAG
nt.links.new(pos.outputs["Z"], hramp.inputs[0])
sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sep.inputs[0])
slope = nt.nodes.new("ShaderNodeMapRange"); slope.inputs[1].default_value = .55; slope.inputs[2].default_value = .85
nt.links.new(sep.outputs["Z"], slope.inputs[0])
mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"
nt.links.new(hramp.outputs[0], mul.inputs[0]); nt.links.new(slope.outputs[0], mul.inputs[1])
mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.inputs[7].default_value = (.93, .96, 1, 1)
nt.links.new(mul.outputs[0], mix.inputs[0]); nt.links.new(tex.outputs["Color"], mix.inputs[6])
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled"); bsdf.inputs["Roughness"].default_value = .85
nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

# Fast shader-based atmospheric perspective haze (20x faster than volumetric ray-marching)
cam_data = nt.nodes.new("ShaderNodeCameraData")
fog_dist = nt.nodes.new("ShaderNodeMapRange")
fog_dist.inputs[1].default_value = 5500.0
fog_dist.inputs[2].default_value = 26000.0
fog_dist.inputs[3].default_value = 0.0
fog_dist.inputs[4].default_value = 0.62
nt.links.new(cam_data.outputs["View Z Depth"], fog_dist.inputs[0])
fog_emit = nt.nodes.new("ShaderNodeEmission")
fog_emit.inputs["Color"].default_value = (0.62, 0.75, 0.90, 1.0)
fog_emit.inputs["Strength"].default_value = 1.0
mix_sh = nt.nodes.new("ShaderNodeMixShader")
nt.links.new(fog_dist.outputs[0], mix_sh.inputs[0])
nt.links.new(bsdf.outputs[0], mix_sh.inputs[1])
nt.links.new(fog_emit.outputs[0], mix_sh.inputs[2])
out = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(mix_sh.outputs[0], out.inputs[0])
ob.data.materials.append(m)

# ---- sun + Nishita sky ----
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sc.collection.objects.link(sun)
sun.data.energy = 4.0; sun.rotation_euler = (math.radians(62), 0, math.radians(135 + 25 * (rank % 5)))
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
sky = w.node_tree.nodes.new("ShaderNodeTexSky"); sky.sky_type = "NISHITA"
sky.sun_elevation = math.radians(28); sky.sun_rotation = math.radians(135 + 25 * (rank % 5)); sky.altitude = h
w.node_tree.links.new(sky.outputs[0], w.node_tree.nodes["Background"].inputs[0])

# ---- camera: summit-locked, style-dependent path ----
iy, ix = np.unravel_index(np.nanargmax(dem), dem.shape)
summit = Vector((xs[ix], xs[::-1][iy], dem[iy, ix] * EXAG))
tgt = bpy.data.objects.new("tgt", None); tgt.location = summit - Vector((0, 0, 120)); sc.collection.objects.link(tgt)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 28 if aspect == "16x9" else 24; cam.data.clip_end = 200000
tt = cam.constraints.new("TRACK_TO"); tt.target = tgt; tt.track_axis = "TRACK_NEGATIVE_Z"; tt.up_axis = "UP_Y"
def path(t):                                   # t in 0..1 -> camera position
    R0, R1 = {"orbit": (9000, 6500), "push": (11000, 5200), "ridge": (8000, 8000), "reveal": (5200, 9500),
              "rise": (7500, 7500), "finale": (14000, 5800)}[style]
    Z0, Z1 = {"rise": (h*EXAG-3800, h*EXAG+900), "reveal": (h*EXAG+400, h*EXAG+1400)}.get(style, (h*EXAG+1800, h*EXAG+700))
    a = math.radians(210 + (95 if style in ("orbit", "finale", "ridge") else 35) * t + 18 * rank)
    e = t * t * (3 - 2 * t); R = R0 + (R1 - R0) * e
    return Vector((summit.x + R * math.cos(a), summit.y + R * math.sin(a), Z0 + (Z1 - Z0) * e))
for f in range(sc.frame_start, sc.frame_end + 1):
    cam.location = path((f - 1) / max(1, sc.frame_end - 1)); cam.keyframe_insert("location", frame=f)
bpy.ops.render.render(animation=True)
