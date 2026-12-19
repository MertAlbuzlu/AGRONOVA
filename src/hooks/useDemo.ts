// The jury demo guide: which step is shown, and what each step sets on screen.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { RULES } from "../config/agriRules";
import { BASE_SCENARIO, type Scenario } from "../modules/climateScenarioService";
import type { DistrictFeature, Province } from "../services/live";
import type { SelectionAction, SelectionState } from "../domain/profile";
import type { LayerId } from "../map/layers";
import type { PanelTab } from "../components/panelTabs";

interface Input {
  provinces: Province[] | null;
  sel: SelectionState;
  dispatch: Dispatch<SelectionAction>;
  provDistricts: DistrictFeature[] | null;
  setSelected: (id: number | null) => void;
  pickDistrict: (id: number | null) => void;
  setLayer: Dispatch<SetStateAction<LayerId>>;
  setMapYear: Dispatch<SetStateAction<"now" | "2050">>;
  setScenarioNow: Dispatch<SetStateAction<Scenario>>;
  setPanelTab: Dispatch<SetStateAction<PanelTab>>;
  setCompareKeys: Dispatch<SetStateAction<string[]>>;
  queueCompareKeys: (keys: string[]) => void;
  setAiOpen: Dispatch<SetStateAction<boolean>>;
  setAiTab: Dispatch<SetStateAction<"plan" | "chat">>;
}

export function useDemo({ provinces, sel, dispatch, provDistricts, setSelected, pickDistrict, setLayer, setMapYear, setScenarioNow, setPanelTab, setCompareKeys, queueCompareKeys, setAiOpen, setAiTab }: Input) {
  const [demo, setDemo] = useState<number | null>(null);
  const pendingDistrict = useRef<string | null>(null); // demo: open this district once the province's districts are loaded
  useEffect(() => {
    const want = pendingDistrict.current;
    const d = want ? provDistricts?.find((x) => x.properties.name === want) : null;
    if (d) { pendingDistrict.current = null; pickDistrict(d.properties.id); }
  }, [provDistricts, pickDistrict]);
  const demoStep = (i: number) => {
    setDemo(i);
    const van = provinces?.findIndex((p) => p.name === "Van") ?? -1;
    const adana = provinces?.findIndex((p) => p.name === "Adana") ?? -1;
    if (i !== 7) setAiOpen(false);
    if (i === 0) { setSelected(null); setLayer("water"); setMapYear("now"); setScenarioNow(BASE_SCENARIO); }
    if (i === 1) { setSelected(null); setLayer("water"); setMapYear("2050"); setScenarioNow(BASE_SCENARIO); }
    if (i === 2) { setMapYear("now"); if (van >= 0) setSelected(van); setLayer("temp"); setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO); }
    if (i === 3) {
      const keys = ["arpa", "bugday", "sekerpancari"];
      if (sel.province === "Van") setCompareKeys(keys); else { queueCompareKeys(keys); if (van >= 0) setSelected(van); }
      dispatch({ type: "product", product: "sekerpancari" }); // after the province action in the same batch, so it is kept
      setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO);
    }
    if (i === 4) {
      setScenarioNow(BASE_SCENARIO); setPanelTab("su"); setLayer("water");
      if (sel.province === "Adana" && provDistricts) { const k = provDistricts.find((x) => x.properties.name === "Kozan"); if (k) pickDistrict(k.properties.id); }
      else { pendingDistrict.current = "Kozan"; if (adana >= 0) setSelected(adana); }
      setTimeout(() => document.getElementById("gecmis")?.scrollIntoView({ behavior: "smooth" }), 600);
    }
    if (i === 5) { setPanelTab("su"); setScenarioNow({ ...RULES.scenario.demo }); setTimeout(() => document.getElementById("senaryo")?.scrollIntoView({ behavior: "smooth" }), 300); }
    if (i === 6) { setPanelTab("su"); setTimeout(() => document.getElementById("su")?.scrollIntoView({ behavior: "smooth" }), 300); }
    if (i === 7) { setScenarioNow(BASE_SCENARIO); setAiTab("chat"); setAiOpen(true); }
  };
  return { demo, setDemo, demoStep };
}
