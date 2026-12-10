/**
 * Mounted once for the whole app, so the automatic chance-of-success run (the demo's first run,
 * and the refresh of a run that went out of date) keeps going when the page changes.
 */
import { useAnalysis } from "../results/use-analysis";
import { useAutoChanceOfSuccess } from "./demo-chance";

export function ChanceHost() {
  const { input, plan } = useAnalysis();
  useAutoChanceOfSuccess(input, plan);
  return null;
}
