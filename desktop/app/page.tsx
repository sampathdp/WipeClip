"use client";

import { useCallback, useState } from "react";
import AutoCreator from "@/components/autoCreator/AutoCreator";
import BrandKits from "@/components/brand/BrandKits";
import VideoEditor, { type IncomingRecording, type IncomingStudio } from "@/components/editor/VideoEditor";
import ScreenRecorder from "@/components/recorder/ScreenRecorder";
import HighlightsStudio from "@/components/studio/HighlightsStudio";
import ImageTools from "./ImageTools";
import type { ApplyOptions } from "@/lib/editor/brand/apply";
import type { RecordingBundle } from "@/lib/recorder/bundle";

/** The desktop app opens straight into the WipeClip editor, which ships
 * only here (the website just links to the download).
 *
 * The screen recorder (desktop only) opens over the editor, which stays
 * mounted underneath so an open project isn't lost; a finished recording
 * is handed to the editor as a new project. The image tools and the
 * Gaming Highlights Studio open over it the same way; the Studio hands its
 * videos and moments to the editor as a new project.
 */
export default function DesktopEditorPage() {
  const [recording, setRecording] = useState(false);
  const [imageTools, setImageTools] = useState(false);
  const [incoming, setIncoming] = useState<IncomingRecording | null>(null);
  const [studio, setStudio] = useState(false);
  const [fromStudio, setFromStudio] = useState<IncomingStudio | null>(null);

  // The Auto Creator stays mounted once opened, so its versions are still
  // there after one has been looked at in the editor.
  const [auto, setAuto] = useState<"closed" | "open" | "hidden">("closed");
  const [toOpen, setToOpen] = useState<{ key: number; id: string } | null>(null);
  const projectOpened = useCallback((key: number) => setToOpen((cur) => (cur?.key === key ? null : cur)), []);

  const [brandOpen, setBrandOpen] = useState(false);
  const [brandRequest, setBrandRequest] = useState<{ key: number; kitId: string; options: ApplyOptions } | null>(null);
  const [brandMessage, setBrandMessage] = useState<string | null>(null);
  const brandApplied = useCallback((_key: number, message: string) => {
    setBrandRequest(null);
    setBrandMessage(message);
  }, []);

  const openInEditor = useCallback((bundle: RecordingBundle) => {
    setIncoming({ key: Date.now(), bundle });
    setRecording(false);
  }, []);

  const imported = useCallback((key: number) => {
    // The editor shows its own error on the import screen if it failed.
    setIncoming((cur) => (cur?.key === key ? null : cur));
  }, []);

  const studioImported = useCallback((key: number) => {
    setFromStudio((cur) => (cur?.key === key ? null : cur));
  }, []);

  return (
    <>
      <VideoEditor
        onRecord={() => setRecording(true)}
        onImageTools={() => setImageTools(true)}
        onStudio={() => setStudio(true)}
        incomingRecording={incoming}
        onRecordingImported={imported}
        incomingStudio={fromStudio}
        onStudioImported={studioImported}
        onAutoCreator={() => setAuto("open")}
        incomingProject={toOpen}
        onProjectOpened={projectOpened}
        onBrandKits={() => {
          setBrandMessage(null);
          setBrandOpen(true);
        }}
        brandRequest={brandRequest}
        onBrandApplied={brandApplied}
        suspended={recording || imageTools || studio || brandOpen || auto === "open"}
      />
      {auto !== "closed" && (
        <AutoCreator
          hidden={auto !== "open"}
          onClose={() => setAuto("hidden")}
          onOpenProject={(id) => {
            setToOpen({ key: Date.now(), id });
            setAuto("hidden");
          }}
        />
      )}
      {brandOpen && (
        <BrandKits
          busy={!!brandRequest}
          message={brandMessage}
          onClose={() => setBrandOpen(false)}
          onApply={(kitId, options) => {
            setBrandMessage(null);
            setBrandRequest({ key: Date.now(), kitId, options });
          }}
        />
      )}
      {imageTools && <ImageTools onClose={() => setImageTools(false)} />}
      {studio && (
        <HighlightsStudio
          onClose={() => setStudio(false)}
          onOpenInEditor={(h) => {
            setFromStudio(h);
            setStudio(false);
          }}
        />
      )}
      {recording && <ScreenRecorder onClose={() => setRecording(false)} onOpenInEditor={openInEditor} />}
    </>
  );
}
