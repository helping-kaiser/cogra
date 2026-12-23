"use client";

// THE DATE OF BIRTH (design/designs/canonical/screens/_shared.jsx
// `BirthDateFields`; Join.md): three typed fields under one label, with no
// preset and no hint. A `<fieldset>` whose `<legend>` is that label, each part
// labelled by its own word, and ONE line for the group: a refusal belongs to
// the date, so every part takes the error state with it and none carries a
// line of its own.

import { useId } from "react";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { FIELD } from "@/lib/ui2/form-fields";

import type { BirthDate } from "./birth-date";

// The platform's own birthday fill tokens (HTML's autofill field names); the
// year, wider for its four digits, is the form's last field.
const PARTS = [
  { key: "day", label: "Day", autoComplete: "bday-day", enterKeyHint: "next", width: "flex-[1_1_0]" },
  { key: "month", label: "Month", autoComplete: "bday-month", enterKeyHint: "next", width: "flex-[1_1_0]" },
  { key: "year", label: "Year", autoComplete: "bday-year", enterKeyHint: "go", width: "flex-[2_1_0]" },
] as const;

export function BirthDateFields({
  value,
  onChange,
  error,
  node,
}: {
  value: BirthDate;
  onChange: (next: BirthDate) => void;
  error: string | null;
  node: DataNode;
}) {
  const id = useId();
  const supportId = `${id}-support`;
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" {...testAttributes(node)}>
      <legend
        className={`mb-1 p-0 text-label-large ${error ? "text-error" : ""}`}
        {...testAttributes(part(node, "label"))}
      >
        Date of birth
      </legend>
      <div className="flex gap-3">
        {PARTS.map(({ key, label, autoComplete, enterKeyHint, width }) => {
          const field = part(node, key);
          return (
            <div key={key} className={`flex min-w-0 flex-col gap-1 ${width}`} {...testAttributes(field)}>
              <label
                htmlFor={`${id}-${key}`}
                className={`text-body-small ${error ? "text-error" : "text-on-surface-variant"}`}
                {...testAttributes(part(field, "label"))}
              >
                {label}
              </label>
              {/* No `name`: a press before the page is live submits nothing of the date into an address. */}
              <input
                id={`${id}-${key}`}
                type="text"
                inputMode="numeric"
                autoComplete={autoComplete}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint={enterKeyHint}
                value={value[key]}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? supportId : undefined}
                onChange={(event) => onChange({ ...value, [key]: event.target.value })}
                className={`${FIELD} ${error ? "border-error" : "border-outline"}`}
                {...testAttributes(part(field, "input"))}
              />
            </div>
          );
        })}
      </div>
      {error !== null && (
        <span id={supportId} role="alert" className="text-body-small text-error" {...testAttributes(part(node, "support"))}>
          {error}
        </span>
      )}
    </fieldset>
  );
}
