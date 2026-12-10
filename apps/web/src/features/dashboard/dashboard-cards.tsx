/**
 * Dashboard cards both views show: upcoming milestones and things to check. Simple view words their
 * labels more plainly; Detailed keeps its labels as they were.
 */
import { milestoneWhen, resolvedByYear } from "../results/milestone-date";
import type { Finding, ProjectionResult } from "@glideworth/core";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, Flag } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Card, CardBody, CardHeader } from "../../components/ui/card";
import { PrivateText } from "../../components/ui/private-text";

export function MilestonesCard({
  upcoming,
  startYear,
  locale,
  simple = false,
}: {
  upcoming: ProjectionResult["milestones"];
  startYear: number;
  locale: string;
  simple?: boolean;
}) {
  return (
    <Card>
      <CardHeader eyebrow={simple ? "Coming up" : "Timeline"} title="Upcoming milestones" />
      <CardBody className="flex flex-col gap-2">
        {upcoming.length === 0 ? (
          <div className="text-ink-3">No milestones reached in this plan.</div>
        ) : null}
        {upcoming.map((m) => {
          const years = Number(m.month!.slice(0, 4)) - startYear;
          return (
            <div key={m.milestoneId} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Flag className="size-3.5 text-ochre" /> {m.name}
              </span>
              <span className="num text-[12.5px] text-ink-2">
                {milestoneWhen(m.month!, resolvedByYear(m), locale)}
                <span className="ml-2 text-ink-3">
                  {years <= 0
                    ? "this year"
                    : simple
                      ? `in ${years} year${years === 1 ? "" : "s"}`
                      : `in ${years}y`}
                </span>
              </span>
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

export function ChecksCard({
  audit,
  simple = false,
}: {
  audit: { findings: Finding[]; source: "audit" | "warnings" };
  simple?: boolean;
}) {
  return (
    <Card>
      <CardHeader
        eyebrow={
          simple
            ? "Worth a look"
            : audit.source === "audit"
              ? "Assumption audit"
              : "Simulation warnings"
        }
        title="Things to check"
        actions={
          <Button size="sm" variant="ghost" asChild>
            <Link to="/insights">
              {simple ? "Ideas and checks" : "Insights"} <ArrowRight />
            </Link>
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-2">
        {audit.findings.length === 0 ? <div className="text-ink-3">Nothing flagged. </div> : null}
        {audit.findings.slice(0, 5).map((x) => (
          <div key={x.code + x.title} className="flex gap-2 text-[13px]">
            <AlertTriangle
              className={`mt-0.5 size-3.5 shrink-0 ${x.severity === "critical" ? "text-negative" : x.severity === "warning" ? "text-warning" : "text-ink-3"}`}
            />
            <span>
              <PrivateText>{x.title}</PrivateText>
            </span>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
