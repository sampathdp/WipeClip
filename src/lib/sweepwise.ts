/**
 * Sweepwise: Codeplay Studios' free, offline disk cleaner for Windows 11.
 * Shared by the /sweepwise page, the sitemap and llms.txt.
 */

import { RELEASES_REPO } from "@/lib/download";

export const SWEEPWISE_PATH = "/sweepwise";

export type SweepwiseRelease = { version: string; url: string };

/** Used when the release host can't be asked. */
const KNOWN_VERSION = "1.0.0";
const installer = (version: string) =>
  `https://github.com/${RELEASES_REPO}/releases/download/sweepwise-v${version}/Sweepwise-${version}-x64.msi`;

/** The newest published Sweepwise installer in the public releases repo
 * (published by Sweepwise's scripts/release.mjs), asked for at most once an
 * hour. An empty URL, when none is published, shows "Coming soon".
 * NEXT_PUBLIC_DOWNLOAD_SWEEPWISE_URL overrides the address. */
export async function getSweepwiseRelease(): Promise<SweepwiseRelease> {
  const override = process.env.NEXT_PUBLIC_DOWNLOAD_SWEEPWISE_URL;
  if (override !== undefined) return { version: KNOWN_VERSION, url: override };
  try {
    const res = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases?per_page=100`, {
      headers: {
        Accept: "application/vnd.github+json",
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
      next: { revalidate: 3600 },
    });
    if (res.ok) {
      const releases = (await res.json()) as { tag_name: string; draft: boolean; prerelease: boolean }[];
      // Newest first, as the host lists them.
      const found = releases.find((r) => !r.draft && !r.prerelease && /^sweepwise-v\d+\.\d+\.\d+$/.test(r.tag_name));
      if (!found) return { version: KNOWN_VERSION, url: "" };
      const version = found.tag_name.slice("sweepwise-v".length);
      return { version, url: installer(version) };
    }
  } catch {
    // Fall through to the known release.
  }
  return { version: KNOWN_VERSION, url: installer(KNOWN_VERSION) };
}

export const SWEEPWISE_IMAGES = {
  icon: "/sweepwise/icon-256.webp",
  logo: "/sweepwise/logo.svg",
};

export const SWEEPWISE_FEATURES = [
  { title: "Quick Clean", text: "One scan of temporary files, caches and other junk, with a clear total before anything is removed." },
  { title: "Deep Clean", text: "A wider sweep of application caches, sorted into safe items and items that need your review." },
  { title: "Storage Analyzer", text: "See which folders and file types take your space, and which files are the largest and the oldest." },
  { title: "Large and duplicate files", text: "Find big files you forgot about and exact duplicates, then choose which copy to keep." },
  { title: "Leftovers of old programs", text: "Spots folders left behind by programs you already uninstalled, and only offers them once the program is confirmed gone." },
  { title: "Startup manager", text: "Review what starts with Windows and switch items off to get a faster start." },
  { title: "Background manager", text: "See which processes are running and how much memory and CPU they use." },
  { title: "Cleanup history", text: "A local log of every cleanup, so you can see what was removed and how much space it freed." },
];

export const SWEEPWISE_SAFETY = [
  "Nothing is deleted until you review the list and confirm.",
  "Only known cache and temporary locations are scanned.",
  "Every item is rated Safe, Review or Protected, and checked again right before it is removed.",
  "Files that are in use are skipped, never forced.",
  "Links are never followed, and registry keys are never deleted.",
  "The app never asks for more permissions on its own.",
  "No account, no ads, no telemetry and no network access.",
];

export const SWEEPWISE_STEPS = [
  { title: "Scan", text: "Pick Quick Clean or Deep Clean. The scan only reads; it changes nothing." },
  { title: "Review", text: "Look through what was found, grouped by category and rated for safety. Untick anything you want to keep." },
  { title: "Clean", text: "Confirm and the selected items are removed. The space you got back is measured from the files really removed." },
];

export const SWEEPWISE_FAQ = [
  {
    q: "Is Sweepwise really free?",
    a: "Yes. It is free to download and use, with no account, no ads and no paid tier.",
  },
  {
    q: "Does it need an internet connection?",
    a: "No. Sweepwise works fully offline. It has no network access and sends no data anywhere. Its history stays on your computer.",
  },
  {
    q: "Is it safe to use?",
    a: "Sweepwise only scans known cache and temporary locations, rates every item Safe, Review or Protected, and asks you to confirm before it removes anything. Files in use are skipped and registry keys are never deleted.",
  },
  {
    q: "Which versions of Windows are supported?",
    a: "Windows 11 (64-bit). The .NET runtime is included, so there is nothing else to install.",
  },
  {
    q: "Why does Windows show a warning when I run the installer?",
    a: 'The installer is not code-signed yet, so Windows SmartScreen shows an unknown publisher notice. Click "More info", then "Run anyway". Compare the file\'s SHA-256 checksum with the one on the release page if you want to verify the download.',
  },
  {
    q: "Where is my data kept?",
    a: "Settings and cleanup history are stored in a local folder in your user profile. Uninstalling the app removes the program; nothing is stored online.",
  },
];
