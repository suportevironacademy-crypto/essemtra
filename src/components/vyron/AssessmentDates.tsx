import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
export function AssessmentDate({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const date = new Date(value);
  const valid = !Number.isNaN(date.getTime());
  return (
    <div className="grid gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="justify-start px-2 text-xs">
              <CalendarDays className="h-4 w-4 shrink-0" />
              {valid ? format(date, "dd MMM yyyy", { locale: ptBR }) : "Escolher data"}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              locale={ptBR}
              mode="single"
              selected={valid ? date : undefined}
              className="pointer-events-auto"
              onSelect={(d) => {
                if (d) onChange(`${format(d, "yyyy-MM-dd")}T${value.slice(11, 16) || "00:00"}`);
              }}
            />
          </PopoverContent>
        </Popover>
        <input
          aria-label={`Horário de ${label}`}
          type="time"
          value={value.slice(11, 16)}
          onChange={(e) => onChange(`${value.slice(0, 10)}T${e.target.value}`)}
          className="assessment-input"
        />
      </div>
    </div>
  );
}
