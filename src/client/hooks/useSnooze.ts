import { useCallback, useState } from "react";

const STORAGE_KEY = "tend.notToday";

interface Snoozed {
  day: string;
  keys: string[];
}

function today(): string {
  return new Date().toLocaleDateString("en-CA");
}

function load(): Snoozed {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Snoozed | null;
    if (parsed && parsed.day === today() && Array.isArray(parsed.keys)) return parsed;
  } catch {
    // A broken value means nothing is put off today.
  }
  return { day: today(), keys: [] };
}

/** Items you put off with "Not today". They come back tomorrow. */
export function useNotToday(): { isPutOff: (key: string) => boolean; putOff: (key: string) => void } {
  const [snoozed, setSnoozed] = useState<Snoozed>(load);

  const putOff = useCallback((key: string): void => {
    setSnoozed((current) => {
      const next = { day: today(), keys: [...(current.day === today() ? current.keys : []), key] };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const isPutOff = useCallback(
    (key: string): boolean => snoozed.day === today() && snoozed.keys.includes(key),
    [snoozed]
  );

  return { isPutOff, putOff };
}
