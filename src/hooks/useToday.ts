// "Today" for rendering, kept in state so render stays pure; it moves on when the local date changes.
import { useEffect, useState } from "react";

export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => { const now = new Date(); if (now.toDateString() !== today.toDateString()) setToday(now); }, 60 * 1000);
    return () => clearInterval(t);
  }, [today]);
  return today;
}
