"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Copy, History, Layers } from "lucide-react";
import { useSelection } from "@/lib/selection-store";
import { publishedVersions, release, versionLink } from "@/lib/version-selection";

const catalog = release?.catalog || "";
const item = "flex items-center gap-2 rounded-md px-2 py-2 w-full hover:bg-muted hover:text-foreground";

export function VersionPicker() {
  const root = useRef(null);
  const [versions, setVersions] = useState([]);
  const [stable, setStable] = useState(null);
  const [location, setLocation] = useState("");
  const [feedback, setFeedback] = useState("");
  const pathname = usePathname();
  const selection = useSelection(pathname?.slice(1));
  const current = versions.find(({ version }) => version === release?.version);
  const label = release?.sourceVersion ? release.version : release?.id || "latest";

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${catalog}/versions.json`, { signal: controller.signal })
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        setVersions(publishedVersions(data));
        setStable(data?.stable);
      })
      .catch(() => {}); // A revision stays usable if the catalog goes offline.
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!location) return;
    function close(event) {
      if (!root.current) return;
      if (event.type === "keydown" ? event.key !== "Escape" : root.current.contains(event.target)) return;
      root.current.open = false;
      if (event.type === "keydown") root.current.querySelector("summary").focus();
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [location]);

  if (!release && !versions.length) return null;
  const href = (id) => versionLink(catalog, id, location, selection?.query);
  async function copy(id) {
    const url = href(id);
    try {
      await navigator.clipboard.writeText(url);
      setFeedback(`Copied link to ${id}`);
    } catch {
      setFeedback(url);
    }
  }

  return (
    <details ref={root} className="relative shrink-0 text-sm" onToggle={(e) => {
      setLocation(e.currentTarget.open ? window.location.href : "");
      setFeedback("");
    }}>
      <summary aria-label={`Recipe version ${label}`}
        className="flex items-center gap-1 cursor-pointer list-none rounded-md border border-border px-2 py-1.5 text-xs font-medium hover:border-vllm-blue/50 hover:text-vllm-blue">
        <Layers size={14} className="sm:hidden" />
        <span className="hidden sm:inline">{label}</span>
        <ChevronDown size={13} />
      </summary>
      {location && (
        <div className="fixed inset-x-4 top-[4.25rem] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 max-h-[calc(100dvh-6rem)] overflow-y-auto bg-card shadow-lg rounded-lg border border-border p-2 z-50">
          <div className="px-2 pt-1 pb-2 text-xs text-muted-foreground">
            Recipe version · {release?.id || "latest"}
            {current && current.current !== release.id && (
              <p className="mt-1 text-amber-700 dark:text-amber-400">Historical revision. The version link now opens {current.current}.</p>
            )}
          </div>
          <a href={href("latest")} className={item}>latest <span className="ml-auto text-xs text-muted-foreground">main</span></a>
          {versions.map(({ version, current: id, state, history }) => (
            <div key={version} className="border-t border-border py-1">
              <a href={href(version)} className={item}>
                {version}
                {stable === id && <span className="text-xs text-vllm-blue">stable</span>}
                <span className="ml-auto text-xs text-muted-foreground">{state}</span>
              </a>
              <details>
                <summary className={`${item} cursor-pointer list-none text-xs text-muted-foreground`}><History size={13} />History ({history.length})</summary>
                {history.map((revision) => (
                  <a key={revision} href={href(revision)} aria-current={revision === release?.id ? "page" : undefined}
                    className={`${item} pl-7 text-xs aria-[current=page]:text-vllm-blue`}>
                    {revision}{revision === id && <span className="ml-auto text-muted-foreground">current</span>}
                  </a>
                ))}
              </details>
            </div>
          ))}
          {release && (
            <div className="border-t border-border pt-1">
              {current && <button type="button" className={item} onClick={() => copy(release.version)}><Copy size={13} />Copy version link</button>}
              <button type="button" className={item} onClick={() => copy(release.id)}><Copy size={13} />Copy permanent link</button>
              <p role="status" className="px-2 text-xs text-muted-foreground break-all">{feedback}</p>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
