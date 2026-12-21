import type { Query } from "@tanstack/react-query";

/**
 * A `refetchInterval` that polls while `every(data)` names an interval, and stops after `max`
 * answers. ABDM callbacks can take minutes or never come: without a cap, a forgotten tab polls
 * forever. A window refocus still refetches after the cap.
 */
export function pollWhile<T>(every: (data: T) => number | false, max = 120) {
  return (query: Query<T, any, any, any>) => {
    const data = query.state.data;
    if (data === undefined || query.state.dataUpdateCount >= max) return false;
    return every(data);
  };
}
