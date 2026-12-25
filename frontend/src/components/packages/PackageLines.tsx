import { CheckCircle2, Clock, X } from "lucide-react";
import { useCopy } from "@/i18n";
import type { PackageLine } from "@/lib/services";

/** What a package includes, or what a student loses. What is coming soon says so in text and has no check mark. */
export function PackageLines({ lines, lost = false }: { lines: PackageLine[]; lost?: boolean }) {
  const { soon } = useCopy().services;
  return (
    <ul className="space-y-3 text-left">
      {lines.map((line) => {
        const Icon = lost ? X : line.soon ? Clock : CheckCircle2;
        return (
          <li key={line.text} className="flex items-start gap-3 text-sm">
            <Icon
              aria-hidden="true"
              className={`h-5 w-5 flex-shrink-0 ${lost ? "text-orange-600" : line.soon ? "text-muted-foreground" : "text-[#3B82F6]"}`}
            />
            <div>
              <span>{line.text}</span>
              {line.soon && <> <span className="text-xs text-muted-foreground">({soon})</span></>}
              {line.about && <> <span className="block text-xs text-muted-foreground">{line.about}</span></>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
