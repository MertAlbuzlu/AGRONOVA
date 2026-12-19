// Presentation (dark) mode, remembered between launches.
import { useEffect, useState } from "react";
import { storeGet, storeSet } from "../services/store";

export function useTheme() {
  const [dark, setDark] = useState(() => storeGet("ab-theme") === "dark");
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; storeSet("ab-theme", dark ? "dark" : "light"); }, [dark]);
  return { dark, setDark };
}
