// 논문 서재 on its own page: what the app's separate library window shows.
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useRuntime } from "../RemoteRuntime";
import { LibraryView } from "../components/LibraryView";
import { m } from "../paraglide/messages.js";

export const Route = createFileRoute("/library")({ component: LibraryPage });

function LibraryPage() {
  const runtime = useRuntime();
  useEffect(() => {
    document.title = m.library_title();
  }, []);
  return (
    <div className="h-full">
      <LibraryView remote={runtime.kind === "ssh"} />
    </div>
  );
}
