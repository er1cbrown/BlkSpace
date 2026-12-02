import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  MSBD515_HOMEWORK_HREF,
  empRecords,
} from "@/lib/clinyard/msbd515-outreach";

export function ClassDesk() {
  const rows = empRecords();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Class desk: salaries + diabetes
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>
          emp.txt is in here for real (10 people, +1.5%). Diabetes visits
          on Homework are still a tiny demo until Canvas CSVs are in the
          folder.
        </p>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b">
                <th className="p-2">Name</th>
                <th className="p-2">City</th>
                <th className="p-2">Salary</th>
                <th className="p-2">+1.5%</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.first}-${row.last}`} className="border-b last:border-0">
                  <td className="p-2 text-foreground">
                    {row.first} {row.last}
                  </td>
                  <td className="p-2">{row.city}</td>
                  <td className="p-2">{row.salary.toLocaleString()}</td>
                  <td className="p-2 text-foreground">
                    {row.increased.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Link href={MSBD515_HOMEWORK_HREF}>
          <Button type="button" size="sm">
            Open in Homework
          </Button>
        </Link>
      </CardContent>
    </Card>
  );
}
