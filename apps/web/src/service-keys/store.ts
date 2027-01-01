import { useCallback, useEffect, useRef, useState } from "react";
import { clearNotice, noticeId, showNotice } from "../notices/store";
import { fetchServiceKeys } from "./api";

export interface ServiceKeys {
  saved: ReadonlySet<string>;
  revision: number;
  mark: (nodeId: string, saved: boolean) => void;
  refresh: () => void;
}

export function useServiceKeys(projectId: string): ServiceKeys {
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [revision, setRevision] = useState(0);
  const latest = useRef(0);

  const refresh: () => void = useCallback(() => {
    const request = ++latest.current;
    const id = noticeId("service-keys", projectId);
    fetchServiceKeys(projectId).then(
      (res) => {
        if (request !== latest.current) return;
        setSaved(new Set(res.keys.filter((k) => k.saved).map((k) => k.nodeId)));
        clearNotice(id);
      },
      () => {
        if (request === latest.current) showNotice({ id, projectId, message: "Couldn't load the saved keys.", retry: refresh });
      },
    );
  }, [projectId]);

  useEffect(() => {
    refresh();
    return () => {
      latest.current++;
    };
  }, [refresh]);

  const mark = useCallback((nodeId: string, isSaved: boolean) => {
    latest.current++;
    setSaved((current) => {
      const next = new Set(current);
      if (isSaved) next.add(nodeId);
      else next.delete(nodeId);
      return next;
    });
    setRevision((r) => r + 1);
  }, []);

  return { saved, revision, mark, refresh };
}
