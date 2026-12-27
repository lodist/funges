// ponytail: the continent comes from the time zone, not a location prompt;
// a visitor abroad sees their home continent until they open the map.
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const HOME_AMERICAS = TIME_ZONE.startsWith('America/');
/** Australia and New Zealand (the Chatham Islands keep their own clock). */
export const HOME_ANZ = /^(Australia\/|Pacific\/(Auckland|Chatham)$)/.test(
  TIME_ZONE
);
