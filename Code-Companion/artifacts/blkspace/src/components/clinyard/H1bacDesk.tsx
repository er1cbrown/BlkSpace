import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  H1BAC_HOMEWORK_HREF,
  H1BAC_REPO,
  H1_RADIUS_CUT,
  H3_CONCAVE_CUT,
  STUDY_CASES,
  WDBC_GROUPS,
  flagMorph,
  type MorphCase,
} from "@/lib/clinyard/h1bac-stats";

export function H1bacDesk() {
  const [radius, setRadius] = useState(String(STUDY_CASES[1]!.radius_mean));
  const [concave, setConcave] = useState(
    String(STUDY_CASES[1]!.concave_points_mean),
  );
  const [texture, setTexture] = useState(String(STUDY_CASES[1]!.texture_mean));

  const row: MorphCase = useMemo(
    () => ({
      id: "live",
      radius_mean: Number(radius) || 0,
      texture_mean: Number(texture) || 0,
      concave_points_mean: Number(concave) || 0,
    }),
    [radius, texture, concave],
  );
  const flag = flagMorph(row);
  const g = WDBC_GROUPS;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">H1BAC morphology use cases</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>
          From{" "}
          <a className="underline" href={H1BAC_REPO}>
            brca-morph
          </a>
          : WDBC 569 FNA nuclei. H1 size, H2 texture is not size, H3 contour.
          Combined H1∧H3 is a study card. Classical only.
        </p>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b">
                <th className="p-2">Use</th>
                <th className="p-2">M mean</th>
                <th className="p-2">B mean</th>
                <th className="p-2">t / r</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <td className="p-2 text-foreground">H1 radius_mean</td>
                <td className="p-2">{g.radius_mean.mMean.toFixed(2)}</td>
                <td className="p-2">{g.radius_mean.bMean.toFixed(2)}</td>
                <td className="p-2">t={g.radius_mean.t.toFixed(1)}</td>
              </tr>
              <tr className="border-b">
                <td className="p-2 text-foreground">H2 r(radius, texture)</td>
                <td className="p-2">rM={g.radius_texture_r.malignant.toFixed(2)}</td>
                <td className="p-2">rB={g.radius_texture_r.benign.toFixed(2)}</td>
                <td className="p-2">r={g.radius_texture_r.all.toFixed(2)}</td>
              </tr>
              <tr>
                <td className="p-2 text-foreground">H3 concave_points</td>
                <td className="p-2">{g.concave_points_mean.mMean.toFixed(3)}</td>
                <td className="p-2">{g.concave_points_mean.bMean.toFixed(3)}</td>
                <td className="p-2">t={g.concave_points_mean.t.toFixed(1)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="space-y-1">
            <span className="text-xs">radius_mean</span>
            <Input
              value={radius}
              onChange={(e) => setRadius(e.target.value)}
              inputMode="decimal"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs">texture_mean</span>
            <Input
              value={texture}
              onChange={(e) => setTexture(e.target.value)}
              inputMode="decimal"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs">concave_points</span>
            <Input
              value={concave}
              onChange={(e) => setConcave(e.target.value)}
              inputMode="decimal"
            />
          </label>
        </div>
        <p className="text-foreground">{flag.note}</p>
        <p className="text-xs">
          Cuts: radius {H1_RADIUS_CUT}, concave {H3_CONCAVE_CUT}. Texture is
          unused in the flag (H2).
        </p>
        <div className="flex flex-wrap gap-2">
          {STUDY_CASES.map((c) => (
            <Button
              key={c.id}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setRadius(String(c.radius_mean));
                setTexture(String(c.texture_mean));
                setConcave(String(c.concave_points_mean));
              }}
            >
              Case {c.id}
            </Button>
          ))}
          <Link href={H1BAC_HOMEWORK_HREF}>
            <Button type="button" size="sm">
              Open in Homework
            </Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
