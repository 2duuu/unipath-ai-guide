import { cn } from "@/lib/utils";
import { LANGUAGES, dictionaries, setLanguage, useCopy, useLanguage } from "@/i18n";

interface LanguageSwitcherProps {
  className?: string;
}

/**
 * Two-button toggle between the interface languages. Each button is named
 * in its own language (and marked with that lang) so a visitor can find
 * their language whatever the page is currently showing.
 */
export function LanguageSwitcher({ className }: LanguageSwitcherProps) {
  const copy = useCopy();
  const language = useLanguage();

  return (
    <div
      role="group"
      aria-label={copy.language.label}
      className={cn("inline-flex h-9 items-stretch rounded-lg border border-border p-0.5", className)}
    >
      {LANGUAGES.map((code) => {
        const active = code === language;
        return (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={active}
            aria-label={dictionaries[code].language.name}
            onClick={() => setLanguage(code)}
            className={cn(
              "rounded-md px-2.5 text-xs font-semibold transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {dictionaries[code].language.short}
          </button>
        );
      })}
    </div>
  );
}

export default LanguageSwitcher;
