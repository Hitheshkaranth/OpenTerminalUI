import { useT } from "../../../../i18n";

type ScorecardGridProps = {
  labels: string[];
  components: number[];
};

export function ScorecardGrid({ labels, components }: ScorecardGridProps) {
  const t = useT();
  return (
    <div className="grid grid-cols-3 gap-1 text-xs">
      {labels.map((label, index) => {
        const ok = components[index] === 1;
        return (
          <div key={label} className={`rounded border p-2 ${ok ? "border-terminal-pos text-terminal-pos" : "border-terminal-neg text-terminal-neg"}`}>
            <div>{t(label)}</div>
            <div>{ok ? t("PASS") : t("FAIL")}</div>
          </div>
        );
      })}
    </div>
  );
}
