import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CLINYARD_SHARE,
  MSBD515_SHELF,
  PAST_PROJECTS,
} from "@/lib/clinyard/project-shelf";

export function ProjectShelf() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Uploaded projects</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>
          Desktop/project is on the yard at{" "}
          <a className="underline" href={`${CLINYARD_SHARE}/`}>
            {CLINYARD_SHARE}/
          </a>
          . I/O assignment is emp.txt + salary_increase.py. Canvas notebook
          stays yours.
        </p>
        <ul className="space-y-1 text-xs">
          {MSBD515_SHELF.map((row) => (
            <li key={row.href}>
              <a className="text-foreground underline" href={row.href}>
                {row.name}
              </a>
              <span className="ml-2">{row.kind}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs font-medium text-foreground">
          All past projects (yard copies + GitHub)
        </p>
        <ul className="space-y-1 text-xs">
          {PAST_PROJECTS.map((row) => (
            <li key={row.href}>
              <a className="text-foreground underline" href={row.href}>
                {row.name}
              </a>
              {row.github ? (
                <>
                  {" "}
                  <a className="underline" href={row.github}>
                    GitHub
                  </a>
                </>
              ) : null}
              <span className="ml-2">{row.note}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Link href="/ide?program=class">
            <Button type="button" size="sm">
              I/O + clinic homework
            </Button>
          </Link>
          <a href="/yard-share/salary_increase.py">
            <Button type="button" size="sm" variant="outline">
              salary_increase.py
            </Button>
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
