import { DEFAULT_RAIL_SELECTION } from "./rail-rules";
import { GEARBOX_PACKAGE_OPTIONS, GEARBOX_STOPS, GEARLESS_PACKAGE_OPTIONS, GEARLESS_STOPS } from "./constants";
import type { Capacity, MotorType, PackageId, QuoteSettings, RailSelection, SupportedStop } from "./types";

/** Gearless offers only these two passenger counts. */
export const GEARLESS_CAPACITIES: readonly Capacity[] = ["8", "13"];

const GEARLESS_IDS = new Set<PackageId>(GEARLESS_PACKAGE_OPTIONS.map((option) => option.value));
const GEARBOX_IDS = new Set<PackageId>(GEARBOX_PACKAGE_OPTIONS.map((option) => option.value));

/**
 * Temporary: the client has no 13-person data yet, so capacity 13 uses the 8-person rules
 * (motor power, rope, fixed counts, pulley and default brands).
 */
export function rulesCapacity(capacity: Capacity): Capacity {
  return capacity === "13" ? "8" : capacity;
}

export function isGearlessPackage(packageId: PackageId): boolean {
  return GEARLESS_IDS.has(packageId);
}

/** The 1-to-1 packages exist only for 8 persons with at most 8 stops. */
function allowsOneToOne(capacity: Capacity, stops: SupportedStop): boolean {
  return capacity === "8" && stops <= 8;
}

function gearlessPackageId(family: "mech" | "full", model: "1to1" | "2to1" | "mrl"): PackageId {
  return `gearless-${family}-${model}-auto`;
}

/** The package menu of the current filters, in the client's order. */
export function getGearlessPackages(capacity: Capacity, stops: SupportedStop): PackageId[] {
  const models: ("1to1" | "2to1" | "mrl")[] = allowsOneToOne(capacity, stops)
    ? ["1to1", "2to1", "mrl"]
    : ["2to1", "mrl"];
  return [
    "rail",
    ...models.map((model) => gearlessPackageId("mech", model)),
    ...models.map((model) => gearlessPackageId("full", model)),
  ];
}

/** Menu options (label + value) of the current filters; labels come from the one constants list. */
export function getGearlessPackageOptions(capacity: Capacity, stops: SupportedStop) {
  const allowed = new Set(getGearlessPackages(capacity, stops));
  return GEARLESS_PACKAGE_OPTIONS.filter((option) => allowed.has(option.value));
}

/** Keep the selected package valid; a lost 1-to-1 package falls back to the same family, 2-to-1. */
export function correctGearlessPackage(
  packageId: PackageId,
  capacity: Capacity,
  stops: SupportedStop,
): PackageId {
  const allowed = getGearlessPackages(capacity, stops);
  if (allowed.includes(packageId)) return packageId;
  if (packageId === "rail") return "rail";
  const family = packageId.includes("full") ? "full" : "mech";
  const fallback = family === "full" ? "gearless-full-2to1-auto" : "gearless-mech-2to1-auto";
  return allowed.includes(fallback) ? fallback : "rail";
}

/**
 * Client rule: with 13 persons, or with more than 8 stops, gearless starts with
 * T9 + T16.T90 instead of the gearbox default T5 + T9.
 */
export function isGearlessRailDefault(capacity: Capacity, stops: SupportedStop): boolean {
  return capacity === "13" || stops > 8;
}

export function getGearlessRailDefault(capacity: Capacity, stops: SupportedStop): RailSelection {
  return isGearlessRailDefault(capacity, stops) ? ["T9", "T16.T90"] : [...DEFAULT_RAIL_SELECTION];
}

function clampStops(stops: SupportedStop, options: readonly SupportedStop[]): SupportedStop {
  if (options.includes(stops)) return stops;
  return stops < options[0] ? options[0] : options[options.length - 1];
}

function gearlessEquivalents(capacity: Capacity, stops: SupportedStop) {
  return {
    capacity: GEARLESS_CAPACITIES.includes(capacity) ? capacity : "8",
    stops: clampStops(stops === 3 ? 4 : stops, GEARLESS_STOPS),
  };
}

/** Which gearless package follows the previously selected package (same family, 1-to-1 when allowed). */
function gearlessPackFor(packageId: PackageId, capacity: Capacity, stops: SupportedStop): PackageId {
  if (packageId === "rail") return "rail";
  const family = packageId.includes("full") ? "full" : "mech";
  const model = allowsOneToOne(capacity, stops) ? "1to1" : "2to1";
  return correctGearlessPackage(gearlessPackageId(family, model), capacity, stops);
}

function gearboxPackFor(packageId: PackageId): PackageId {
  if (packageId === "rail") return "rail";
  return packageId.includes("full") ? "full-auto" : "mech-auto";
}

/**
 * Filter changes that also repair the dependent selections. Every gearless entry point sets the
 * default rails once, so the user can still choose other rails afterwards.
 */
export function switchMotor(settings: QuoteSettings, motor: MotorType): Partial<QuoteSettings> {
  if (motor === "gearless") {
    const { capacity, stops } = gearlessEquivalents(settings.capacity, settings.stops);
    return {
      motor,
      capacity,
      stops,
      pack: gearlessPackFor(settings.pack, capacity, stops),
      railTypes: getGearlessRailDefault(capacity, stops),
      excluded: [],
    };
  }
  return {
    motor,
    capacity: settings.capacity === "13" ? "8" : settings.capacity,
    stops: clampStops(settings.stops, GEARBOX_STOPS),
    pack: GEARBOX_IDS.has(settings.pack) ? settings.pack : gearboxPackFor(settings.pack),
    excluded: [],
  };
}

export function changeCapacity(settings: QuoteSettings, capacity: Capacity): Partial<QuoteSettings> {
  if (settings.motor !== "gearless") return { capacity };
  const stops = clampStops(settings.stops, GEARLESS_STOPS);
  return {
    capacity,
    pack: correctGearlessPackage(settings.pack, capacity, stops),
    railTypes: getGearlessRailDefault(capacity, stops),
    excluded: [],
  };
}

export function changeStops(settings: QuoteSettings, stops: SupportedStop): Partial<QuoteSettings> {
  if (settings.motor !== "gearless") return { stops };
  return {
    stops,
    pack: correctGearlessPackage(settings.pack, settings.capacity, stops),
    railTypes: getGearlessRailDefault(settings.capacity, stops),
    excluded: [],
  };
}
