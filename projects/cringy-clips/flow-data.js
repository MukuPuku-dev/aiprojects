/* ---------- Cringy Clips — 9:16 Studio Fashion Lookbook Data & Prompt Engine ---------- */

const CRINGY_DEFAULTS = {
  camera: "Static tripod shot",
  format: "vertical 9:16 fashion lookbook video",
  lightingAndSet: "bright soft even studio lighting against a solid matte olive-green wall and beige tiled floor",
  choreography: "walks in from the left, pauses centered with one hand on her hip, smiles warmly, then turns smoothly 180 degrees",
  audio: "Complete silence. No music, no speech, no footsteps, no ambient audio."
};

const CRINGY_COUNTRIES = [
  "North Indian",
  "South Indian",
  "Nepali",
  "Korean",
  "Japanese",
  "Brazilian",
  "Italian",
  "French",
  "Thai",
  "Turkish",
  "Moroccan",
  "Spanish",
  "American"
];

const CRINGY_STYLE_PRESETS = {
  outfits: [
    "a floral pink top, embroidered grey leggings",
    "a fitted deep-crimson halter crop top and high-waisted slit pencil skirt",
    "an off-shoulder emerald satin bodycon mini dress with ruched sides",
    "a sleeveless backless ivory silk slip dress with a thigh-high side slit",
    "a modern plunging-neck sequined Indo-Western blouse with a draped sheer chiffon saree",
    "a sculpted black corset top with high-waisted distressed denim shorts",
    "a pastel lavender ribbed crop tank and high-waisted fitted yoga flares",
    "a metallic gold one-shoulder mini cocktail dress with subtle waist cutouts",
    "a breezy coral wrap halter sundress with an open tie-back",
    "a tailored mocha cropped blazer worn over a lace bralette and sleek mini skirt"
  ],
  hairstyles: [
    "white jasmine flowers in a low bun",
    "long glossy waves cascading past her shoulders",
    "a sleek high ponytail with face-framing tendrils",
    "a messy high bun with loose soft strands",
    "center-parted straight silky hair tucked behind one ear",
    "soft beachy curls swept to one side",
    "a braided half-up crown with wavy lengths"
  ],
  shoes: [
    "white sneakers",
    "strappy gold stiletto heels",
    "nude pointed-toe pumps",
    "clear-strap block heels",
    "sleek black ankle-strap stilettos",
    "embellished silver flat sandals",
    "chunky white platform trainers",
    "knee-high black suede heeled boots"
  ],
  jewellery: [
    "red bangles",
    "gold jhumka earrings and delicate layered gold chains",
    "minimalist diamond studs and a slim gold wrist cuff",
    "oversized gold hoop earrings and stacked rings",
    "pearl drop earrings and a dainty choker necklace",
    "oxidized silver bangles and a delicate nose pin",
    "no jewellery (clean bare-skin minimal look)"
  ],
  sets: [
    "bright soft even studio lighting against a solid matte olive-green wall and beige tiled floor",
    "bright soft even studio lighting against a warm matte terracotta wall and cream travertine tiled floor",
    "bright soft even studio lighting against a clean off-white seamless cyclorama wall and light oak floor",
    "bright soft even studio lighting against a soft matte sage-grey wall and polished beige stone tiles",
    "bright soft even studio lighting against a pastel blush-sand matte wall and pale marble tiled floor"
  ],
  poses: [
    "walks in from the left, pauses centered with one hand on her hip, smiles warmly, then turns smoothly 180 degrees",
    "walks in from the right, stops centered with a confident runway stance, shifts weight to one hip, smiles at the camera, then executes a slow 360-degree turn",
    "steps into frame from the left, pauses centered to adjust her hair softly, gives a playful over-the-shoulder glance, then turns smoothly 180 degrees",
    "walks smoothly to center frame, places both hands lightly on her waist, smiles brightly, turns 90 degrees to show the side silhouette, then completes a 180-degree turn",
    "enters from the left with a poised catwalk stride, stops centered, tilts her head with a warm confident smile, and turns gracefully 180 degrees to showcase the back detail"
  ]
};

const CRINGY_CLIPS = [
  {
    id: "cc-1",
    title: "Floral Pink & Jasmine Classic",
    country: "North Indian",
    look: "A young North Indian woman with a fair luminous complexion",
    dress: "a floral pink top, embroidered grey leggings",
    shoes: "white sneakers",
    jewellery: "red bangles",
    hair: "white jasmine flowers in a low bun",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Indo-Casual", "Reference Look"]
  },
  {
    id: "cc-2",
    title: "Crimson Halter & High-Slit Glam",
    country: "North Indian",
    look: "A young North Indian woman with glowing warm-fair skin and expressive dark eyes",
    dress: "a fitted deep-crimson halter-neck crop top and a sleek high-waisted black skirt with a side thigh slit",
    shoes: "black ankle-strap stiletto heels",
    jewellery: "delicate gold hoop earrings and a thin waist chain",
    hair: "long glossy dark waves cascading past her shoulders",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Bold Glam", "Evening"]
  },
  {
    id: "cc-3",
    title: "Modern Draped Chiffon Saree",
    country: "Nepali",
    look: "A young Nepali woman with a radiant golden complexion and warm smile",
    dress: "a modern sleeveless sequined rose-gold halter blouse paired with a lightweight sheer blush chiffon saree draped gracefully",
    shoes: "strappy gold stiletto heels",
    jewellery: "delicate pearl drop earrings and slim gold bangles",
    hair: "soft loose curls swept over one shoulder",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: "walks in from the left, pauses centered with one hand on her hip, smiles warmly, then turns smoothly 180 degrees to show the tie-back blouse",
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Indo-Western", "Saree"]
  },
  {
    id: "cc-4",
    title: "Emerald Satin Off-Shoulder Bodycon",
    country: "South Indian",
    look: "A young South Indian woman with rich luminous bronze skin and striking eyes",
    dress: "a figure-hugging off-shoulder emerald-green satin bodycon mini dress with ruched sides",
    shoes: "metallic gold strappy heels",
    jewellery: "small gold stud earrings and a sleek gold cuff bracelet",
    hair: "a sleek low ponytail with a center part",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Partywear", "Satin"]
  },
  {
    id: "cc-5",
    title: "Seoul Minimal Corset & Mini",
    country: "Korean",
    look: "A young Korean woman with porcelain dewy skin and crisp editorial features",
    dress: "a structured ivory satin corset crop top paired with a pleated charcoal micro-mini skirt",
    shoes: "chunky white platform sneakers with sheer ankle socks",
    jewellery: "silver heart pendant necklace and thin silver hoop earrings",
    hair: "silky straight dark hair with wispy bangs",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["K-Fashion", "Street Chic"]
  },
  {
    id: "cc-6",
    title: "Rio Coral Resort Cutout Dress",
    country: "Brazilian",
    look: "A young Brazilian woman with sun-kissed caramel skin and athletic poise",
    dress: "a vibrant coral halter-neck cutout mini sundress with an open tie-back",
    shoes: "nude strappy block heels",
    jewellery: "layered gold necklaces and stacked thin gold rings",
    hair: "voluminous beachy honey-brown curls",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: "walks in from the left, pauses centered with one hand on her hip, smiles warmly, then turns smoothly 180 degrees to showcase the open tie-back",
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Resort", "Summer"]
  },
  {
    id: "cc-7",
    title: "Milan Backless Ivory Silk Slip",
    country: "Italian",
    look: "A young Italian woman with olive radiant skin and confident runway posture",
    dress: "a draped backless ivory silk cowl-neck midi slip dress with a high side slit",
    shoes: "minimalist clear-strap stiletto sandals",
    jewellery: "no jewellery (clean bare-skin minimal look)",
    hair: "a chic messy high bun with loose face-framing strands",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Luxury", "Minimal"]
  },
  {
    id: "cc-8",
    title: "Bangkok Ribbed Athleisure Co-Ord",
    country: "Thai",
    look: "A young Thai woman with smooth warm-ivory skin and bright friendly expression",
    dress: "a pastel lavender cropped ribbed halter tank and fitted high-waisted flare leggings",
    shoes: "clean white running sneakers",
    jewellery: "a slim silver watch and tiny stud earrings",
    hair: "a neat high ponytail with soft tendrils",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Athleisure", "Clean Fit"]
  },
  {
    id: "cc-9",
    title: "Parisian Cropped Blazer & Lace Set",
    country: "French",
    look: "A young French woman with fair rosy complexion and effortless chic charm",
    dress: "a tailored mocha cropped blazer worn open over a sleek black lace bralette and high-waisted fitted mini skirt",
    shoes: "pointed-toe black patent pumps",
    jewellery: "small gold huggie earrings and a dainty gold chain",
    hair: "chin-length textured brunette bob with soft waves",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Chic", "Editorial"]
  },
  {
    id: "cc-10",
    title: "Istanbul Metallic One-Shoulder Mini",
    country: "Turkish",
    look: "A young Turkish woman with fair olive skin and striking hazel eyes",
    dress: "a shimmering champagne-gold one-shoulder bodycon mini dress with a subtle waist cutout",
    shoes: "metallic gold stiletto sandals",
    jewellery: "statement teardrop earrings and a thin tennis bracelet",
    hair: "sleek center-parted dark hair tucked behind her ears",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Cocktail", "Evening"]
  },
  {
    id: "cc-11",
    title: "Tokyo Fitted Knit & Denim Shorts",
    country: "Japanese",
    look: "A young Japanese woman with fair luminous skin and sweet poised smile",
    dress: "an off-shoulder cream ribbed cropped knit top and high-waisted light-wash denim shorts",
    shoes: "white canvas low-top sneakers",
    jewellery: "no jewellery (clean bare-skin minimal look)",
    hair: "shoulder-length layered dark hair with soft inward curls",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Casual Chic", "Summer"]
  },
  {
    id: "cc-12",
    title: "Marrakech Jewel-Tone Co-Ord Set",
    country: "Moroccan",
    look: "A young Moroccan woman with warm golden-olive complexion and dark wavy hair",
    dress: "a fitted royal-blue knotted crop top and a flowing high-slit satin maxi skirt",
    shoes: "embellished gold flat strappy sandals",
    jewellery: "stacked gold bangles and ornate gold drop earrings",
    hair: "long voluminous dark waves parted to the side",
    set: CRINGY_DEFAULTS.lightingAndSet,
    pose: CRINGY_DEFAULTS.choreography,
    audio: CRINGY_DEFAULTS.audio,
    tags: ["Resort Glam", "Flowy"]
  }
];

function buildCringyClipPrompt(clip, aspect) {
  if (!clip) return "";
  const ar = aspect === "16:9" ? "16:9" : "9:16";
  const formatLine = ar === "9:16"
    ? "vertical 9:16 fashion lookbook video"
    : "horizontal 16:9 fashion lookbook video";

  if (clip.customPrompt && clip.customPrompt.trim()) {
    let raw = clip.customPrompt.trim();
    if (ar === "16:9" && raw.includes("9:16")) raw = raw.replace(/vertical 9:16/gi, "horizontal 16:9").replace(/9:16/g, "16:9");
    return raw;
  }

  const setText = (clip.set || CRINGY_DEFAULTS.lightingAndSet).trim().replace(/\.$/, "");
  const lookText = (clip.look || `A young ${clip.country || "North Indian"} woman`).trim().replace(/\.$/, "");
  const wearParts = [];
  if (clip.dress && clip.dress.trim()) wearParts.push(clip.dress.trim().replace(/\.$/, ""));
  if (clip.shoes && clip.shoes.trim()) wearParts.push(clip.shoes.trim().replace(/\.$/, ""));

  const jew = (clip.jewellery || "").trim().replace(/\.$/, "");
  const hasJewellery = jew && !/^(none|no jewellery|no jewelry|nil|-)$/i.test(jew) && !/^no jewellery\b/i.test(jew);
  if (hasJewellery) wearParts.push(jew);

  const hair = (clip.hair || "").trim().replace(/\.$/, "");
  let wearSentence = "";
  if (wearParts.length === 1 && !hair) {
    wearSentence = `wearing ${wearParts[0]}`;
  } else if (wearParts.length > 0 && hair) {
    wearSentence = `wearing ${wearParts.join(", ")}, and ${hair}`;
  } else if (wearParts.length > 1) {
    const last = wearParts.pop();
    wearSentence = `wearing ${wearParts.join(", ")}, and ${last}`;
  } else if (hair) {
    wearSentence = `with ${hair}`;
  }

  const poseText = (clip.pose || CRINGY_DEFAULTS.choreography).trim().replace(/\.$/, "");
  const audioText = (clip.audio || CRINGY_DEFAULTS.audio).trim();

  const header = `${CRINGY_DEFAULTS.camera}, ${formatLine}, ${setText}.`;
  const subject = `${lookText} ${wearSentence} ${poseText}.`.replace(/\s+/g, " ");
  return `${header} ${subject} ${audioText}`.trim();
}

function cringyClipPromptFor(index, aspect) {
  const clip = CRINGY_CLIPS[index] || CRINGY_CLIPS[0];
  return buildCringyClipPrompt(clip, aspect || "9:16");
}

function cringyClipCaptionFor(clip, index) {
  const c = typeof clip === "number" ? (CRINGY_CLIPS[clip] || CRINGY_CLIPS[0]) : clip;
  const num = typeof index === "number" ? index + 1 : 1;
  const countryTag = String(c.country || "Fashion").replace(/[^a-zA-Z0-9]/g, "");
  return `✨ Look #${num}: ${c.title}\n👗 ${c.dress || "Studio Lookbook"}\n🌍 ${c.country || "Global"} Fashion Lookbook\n\n#FashionLookbook #OOTD #${countryTag}Fashion #StyleInspo #OutfitCheck #Lookbook`;
}
