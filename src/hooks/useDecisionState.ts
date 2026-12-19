// Decision modules' inputs: comparison set, what-if scenario (with its debounced copy), operation type, panel tab.
import { useEffect, useRef, useState } from "react";
import { RULES, type OperationType } from "../config/agriRules";
import { defaultCompareKeys } from "../modules/cropComparisonService";
import { BASE_SCENARIO, type Scenario } from "../modules/climateScenarioService";
import type { ProvinceProfile } from "../domain/profile";
import type { PanelTab } from "../components/panelTabs";

export function useDecisionState(profile: ProvinceProfile | null) {
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const pendingCompare = useRef<string[] | null>(null); // set by the demo before the province switch lands
  useEffect(() => { setCompareKeys(pendingCompare.current ?? defaultCompareKeys(profile)); pendingCompare.current = null; }, [profile]);
  /** The comparison set to use once the next province's profile lands (instead of its default set). */
  const queueCompareKeys = (keys: string[]) => { pendingCompare.current = keys; };
  const [scenario, setScenarioNow] = useState<Scenario>(BASE_SCENARIO);
  const [scenarioDebounced, setScenarioDebounced] = useState<Scenario>(BASE_SCENARIO);
  useEffect(() => { const t = setTimeout(() => setScenarioDebounced(scenario), RULES.scenario.debounceMs); return () => clearTimeout(t); }, [scenario]);
  const [operation, setOperation] = useState<OperationType>("ilaclama");
  const [panelTab, setPanelTab] = useState<PanelTab>("urunler");
  return { compareKeys, setCompareKeys, queueCompareKeys, scenario, setScenarioNow, scenarioDebounced, operation, setOperation, panelTab, setPanelTab };
}
