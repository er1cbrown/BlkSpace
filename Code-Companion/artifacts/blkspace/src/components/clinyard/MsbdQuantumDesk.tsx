import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  A1C_CUT,
  A1C_VISIT_N,
  BMI_IQR_HIGH,
  BMI_IQR_LOW,
  BMI_N,
  KERNEL_MODELS,
  MSBD515_QUANTUM_HREF,
  OUTREACH_RATES,
  bestCatchModel,
  outreachOrder,
} from "@/lib/clinyard/msbd515-quantum";

export function MsbdQuantumDesk() {
  const order = outreachOrder();
  const best = bestCatchModel();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          MSBD 515 clinic + quantum kernel
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>
          From Desktop/project APA figures. Outreach is the insurance table.
          The 2-qubit kernel and class-weighted RBF run the same split on
          glucose+BMI. Similar catch (14/16 vs 14/16) is the comparative
          analysis use case.
        </p>
        <p className="text-xs">
          BMI n={BMI_N}, IQR {BMI_IQR_LOW}–{BMI_IQR_HIGH}. HbA1c n={A1C_VISIT_N}
          , cutoff {A1C_CUT}%.
        </p>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b">
                <th className="p-2">Insurance</th>
                <th className="p-2">A1c ≥ 9%</th>
                <th className="p-2">n</th>
              </tr>
            </thead>
            <tbody>
              {OUTREACH_RATES.map((row) => (
                <tr key={row.insurance} className="border-b last:border-0">
                  <td className="p-2 text-foreground">{row.insurance}</td>
                  <td className="p-2">{row.pct}%</td>
                  <td className="p-2">{row.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-foreground">
          Use: fund {order[0]!.insurance} first, then {order[1]!.insurance}.
        </p>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b">
                <th className="p-2">Model</th>
                <th className="p-2">Caught/16</th>
                <th className="p-2">FA</th>
                <th className="p-2">κ</th>
              </tr>
            </thead>
            <tbody>
              {KERNEL_MODELS.map((row) => (
                <tr key={row.name} className="border-b last:border-0">
                  <td className="p-2 text-foreground">{row.name}</td>
                  <td className="p-2">{row.caught}</td>
                  <td className="p-2">{row.falseAlarms}</td>
                  <td className="p-2">{row.kappa.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Use: equal-weight kernel as a cautious screen (7 caught, 0 FA).
          Reweighting puts kernel and RBF at the same 14/16 catch. That
          similar accuracy is the comparative proof. Small gap is false
          alarms (12 vs 10) and κ ({best.kappa.toFixed(3)} on {best.name}).
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <img
            src="/images/clinyard/uncontrolled_by_insurance.png"
            alt="Uncontrolled diabetes by insurance, most recent HbA1c"
            className="w-full rounded-md border"
          />
          <img
            src="/images/clinyard/hba1c_combined.png"
            alt="HbA1c histogram and insurance bars"
            className="w-full rounded-md border"
          />
        </div>
        <Link href={MSBD515_QUANTUM_HREF}>
          <Button type="button" size="sm">
            Open class desk
          </Button>
        </Link>
      </CardContent>
    </Card>
  );
}
