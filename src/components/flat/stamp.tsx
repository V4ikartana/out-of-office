"use client";

import { useEffect } from "react";
import { play } from "@/lib/sound";

/** Your answer, stamped on the paper (D-085). It slams only right after you answer. The list below says it in words. */
export function Stamp({ yes, fresh }: { yes: boolean; fresh: boolean }) {
  useEffect(() => {
    if (fresh) play("stamp", 0.22);
  }, [fresh]);
  return (
    <span aria-hidden="true" className="stamp" data-no={yes ? undefined : ""} data-fresh={fresh ? "" : undefined}>
      {yes ? "Agreed" : "No"}
    </span>
  );
}
