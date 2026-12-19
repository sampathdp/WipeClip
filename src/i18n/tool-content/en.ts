import type { ToolContentSet } from "./types";

const en: ToolContentSet = {
  removeBackground: {
    answer:
      "To remove the background from a picture, upload a JPG, PNG or WebP (up to 25 MB) and WipeClip returns a transparent PNG, with nothing to trace by hand. One reduced-size cutout a day is free without an account.",
    compare: {
      title: "Background removal vs. cropping, blurring or manual editing",
      head: ["Method", "What happens to the background", "Use it when"],
      rows: [
        ["Background removal (this tool)", "Removed, leaving a transparent PNG", "Product shots, profile pictures, slides, stickers"],
        ["Cropping", "Only what is outside the rectangle goes; the background around the subject stays", "The subject already fills the frame and the background is fine"],
        ["Blurring the background", "Still there, only softened", "You want context but the eye on the subject"],
        ["Manual selection in a photo editor", "You trace the edge yourself", "Complex edges on one important image, with time to spare"],
      ],
    },
    useCases: {
      title: "What a transparent PNG is good for",
      items: [
        { title: "Product listings", text: "Put the item on white or a flat color for a shop or a classified ad." },
        { title: "Profile pictures and CVs", text: "Swap a busy backdrop for any color in your document." },
        { title: "Slides and documents", text: "Drop the subject onto a slide with no rectangle around it." },
        { title: "Stickers and thumbnails", text: "Layer the cutout over another picture or a headline." },
      ],
    },
    limits: {
      title: "Where it struggles",
      items: [
        "Hair, fur, glass and smoke can lose fine detail or keep a faint fringe.",
        "A subject close in color to its backdrop is harder to separate.",
        "On a plain backdrop, a patch of background fully enclosed by the subject (between an arm and the body, say) may stay.",
        "There is no manual brush to correct the result.",
        "Images over 25 MB, or over 6,000 pixels on the longest side, are rejected.",
      ],
    },
    next: { text: "Does the cutout look a little soft?", path: "/sharpen-image", label: "Sharpen the picture" },
    faqs: [
      {
        q: "How do I make a transparent PNG from a JPG?",
        a: "Upload the JPG, check the preview on the checkerboard and download it: the result is a PNG with transparency. If your picture already has a transparent background, the tool keeps it and only cleans the edges.",
      },
      {
        q: "Can I get a white background instead of a transparent one?",
        a: "The tool delivers a transparent PNG. For white, place that PNG on a white layer or slide in any editor.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "To sharpen a soft photo online, upload it, pick Light, Standard or Strong and download the result. Sharpening raises the contrast of edges already in the picture; it cannot rebuild detail lost to heavy blur. One reduced-size photo a day is free without an account.",
    compare: {
      title: "Sharpening vs. upscaling, manual editing or retaking",
      head: ["Method", "What it does", "Best for"],
      rows: [
        ["Online sharpener (this tool)", "Boosts edge contrast in three strengths, leaving flat areas mostly alone", "A quick fix without installing software"],
        ["Unsharp mask in a photo editor", "You set amount, radius and threshold yourself", "Fine control over an important image"],
        ["Upscaling", "Adds pixels to make the picture larger", "Printing big; this tool does not upscale"],
        ["Retaking the photo", "Captures real detail", "Badly blurred or missed focus"],
      ],
    },
    useCases: {
      title: "When a picture sharpener helps",
      items: [
        { title: "Resized photos", text: "Shrinking an image often softens edges; sharpening defines them again." },
        { title: "Photos from messaging apps", text: "A compressed picture looks less flat at Light strength." },
        { title: "Documents and screenshots", text: "Letter edges gain contrast." },
        { title: "Product photos", text: "Texture and edges stand out more in a listing." },
      ],
    },
    limits: {
      title: "What sharpening cannot do",
      items: [
        "Fix camera shake or missed focus: a badly blurred image is beyond this tool.",
        "Add resolution: the result keeps the same dimensions.",
        "Avoid every side effect: on noisy or heavily compressed pictures the flaws can show more, especially at Strong.",
        "The result is a PNG, which can be a bigger file than the original JPG.",
        "Upload limits: 25 MB and 6,000 pixels on the longest side.",
      ],
    },
    next: { text: "Want to cut out the subject next?", path: "/remove-background", label: "Remove the photo's background" },
    faqs: [
      {
        q: "How do I fix a blurry picture?",
        a: "If it is only a little soft, Standard or Strong brings back edge definition. If the subject is unreadable because of movement or bad focus, no sharpener restores it: retake the photo or find the original file.",
      },
      {
        q: "Can it make blurry text readable?",
        a: "Slightly soft text gains contrast and reads more comfortably. Letters that can no longer be told apart are not rebuilt.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "To extract a frame from a video, open the file here, move to the moment you want and save it as a PNG. Your own browser reads the video, so it is never uploaded. One reduced-size download a day is free; full resolution matches the video.",
    compare: {
      title: "Extracting a frame vs. taking a screenshot",
      head: ["Method", "Resolution you get", "Watch out for"],
      rows: [
        ["Frame grabber (this tool)", "The video's own", "Your browser has to be able to play the format"],
        ["Screenshot", "That of the area shown on your screen", "Player controls and scaling can end up in the picture"],
        ["Export from a video editor", "That of the project", "You need to install it and set up a project"],
      ],
    },
    useCases: {
      title: "Why grab a still from a video",
      items: [
        { title: "Thumbnails and covers", text: "Pick the most telling moment of your clip." },
        { title: "Photos from your own footage", text: "Keep a memory or a product you filmed but never photographed." },
        { title: "Documentation", text: "Freeze the exact step of a demo or a bug." },
        { title: "Visual reference", text: "Save a composition to repeat on the next shoot." },
      ],
    },
    limits: {
      title: "Limits worth knowing",
      items: [
        "Only formats your browser can decode work, usually MP4 and WebM. Some MOV, MKV or HEVC files will not open.",
        "The video can be at most 500 MB.",
        "The still is no sharper than the video: motion blur in that moment stays.",
        "Frames are captured one at a time; there is no automatic export of every frame.",
      ],
    },
    next: { text: "Is the frame a bit soft?", path: "/sharpen-image", label: "Sharpen the extracted frame" },
    faqs: [
      {
        q: "Why is my extracted frame blurry?",
        a: "Video often has motion blur during fast action. Choose a calmer moment a few frames earlier or later, then sharpen lightly if needed.",
      },
      {
        q: "Can I get a picture from a video without software?",
        a: "Yes. The tool runs entirely in the browser, on a computer or a phone, with nothing to install.",
      },
    ],
  },
};

export default en;
