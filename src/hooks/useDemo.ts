// The jury demo guide: which step is shown, and what each step sets on screen.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { RULES } from "../config/agriRules";
import { BASE_SCENARIO, type Scenario } from "../modules/climateScenarioService";
import type { DistrictFeature, Province } from "../services/live";
import type { SelectionAction, SelectionState } from "../domain/profile";
import type { LayerId } from "../map/layers";
import type { PanelTab } from "../components/panelTabs";
import { createScrollScheduler, DEMO_STEPS, DEMO_TARGET } from "../demo/demoSteps";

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
  // Pending scrolls are cancelled when another step starts, when the demo closes and when the app unmounts.
  const [scroller] = useState(createScrollScheduler);
  useEffect(() => () => scroller.cancel(), [scroller]);
  useEffect(() => { if (demo == null) scroller.cancel(); }, [demo, scroller]);
  const demoStep = (i: number) => {
    scroller.cancel(); // the previous step's scroll belongs to a step that is no longer shown
    setDemo(i);
    const id = DEMO_STEPS[i]?.id;
    const van = provinces?.findIndex((p) => p.name === "Van") ?? -1;
    const adana = provinces?.findIndex((p) => p.name === "Adana") ?? -1;
    if (id !== "ai") setAiOpen(false);
    switch (id) {
      case "problem": setSelected(null); setLayer("water"); setMapYear("now"); setScenarioNow(BASE_SCENARIO); break;
      case "y2050": setSelected(null); setLayer("water"); setMapYear("2050"); setScenarioNow(BASE_SCENARIO); break;
      case "van": setMapYear("now"); if (van >= 0) setSelected(van); setLayer("temp"); setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO); break;
      case "karsilastirma": {
        const keys = ["arpa", "bugday", "sekerpancari"];
        if (sel.province === "Van") setCompareKeys(keys); else { queueCompareKeys(keys); if (van >= 0) setSelected(van); }
        dispatch({ type: "product", product: "sekerpancari" }); // after the province action in the same batch, so it is kept
        setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO);
        break;
      }
      case "ilce":
        setScenarioNow(BASE_SCENARIO); setPanelTab("su"); setLayer("water");
        if (sel.province === "Adana" && provDistricts) { const k = provDistricts.find((x) => x.properties.name === "Kozan"); if (k) pickDistrict(k.properties.id); }
        else { pendingDistrict.current = "Kozan"; if (adana >= 0) setSelected(adana); }
        scroller.later(DEMO_TARGET.history, 600);
        break;
      case "senaryo": setPanelTab("su"); setScenarioNow({ ...RULES.scenario.demo }); scroller.later(DEMO_TARGET.scenario, 300); break;
      case "etki": setPanelTab("su"); scroller.later(DEMO_TARGET.water, 300); break;
      case "ai": setScenarioNow(BASE_SCENARIO); setAiTab("chat"); setAiOpen(true); break;
    }
  };
  return { demo, setDemo, demoStep };
}
