// ponytail: the continent comes from the time zone, not a location prompt;
// a visitor abroad sees their home continent until they open the map.
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const HOME_AMERICAS = TIME_ZONE.startsWith('America/');
/** Australia and New Zealand (the Chatham Islands keep their own clock). */
export const HOME_ANZ = /^(Australia\/|Pacific\/(Auckland|Chatham)$)/.test(
  TIME_ZONE
);
/** Russia's own time zones, Kaliningrad to Chukotka. */
export const HOME_RUSSIA =
  /^(Europe\/(Kaliningrad|Moscow|Kirov|Volgograd|Astrakhan|Saratov|Ulyanovsk|Samara)|Asia\/(Yekaterinburg|Omsk|Novosibirsk|Barnaul|Tomsk|Novokuznetsk|Krasnoyarsk|Irkutsk|Chita|Yakutsk|Khandyga|Vladivostok|Ust-Nera|Magadan|Sakhalin|Srednekolymsk|Kamchatka|Anadyr))$/.test(
    TIME_ZONE
  );
