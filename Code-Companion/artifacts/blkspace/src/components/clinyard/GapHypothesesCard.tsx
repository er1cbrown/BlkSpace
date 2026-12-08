import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  GAPS_HREF,
  GAP_HYPOTHESES,
} from "@/lib/clinyard/bridge-gap-hypotheses";

export function GapHypothesesCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Bridge · gap · hypotheses
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>
          Homegroup, /dav, sendme, diabetes outreach, H1BAC morphology, and
          quantum vs clinic in one table.
        </p>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b">
                <th className="p-2">Id</th>
                <th className="p-2">Gap</th>
                <th className="p-2">Source</th>
              </tr>
            </thead>
            <tbody>
              {GAP_HYPOTHESES.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="p-2 text-foreground">{row.id}</td>
                  <td className="p-2">{row.gap}</td>
                  <td className="p-2">{row.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Link href={GAPS_HREF}>
          <Button type="button" size="sm">
            Open in Homework
          </Button>
        </Link>
      </CardContent>
    </Card>
  );
}
