import type { FormEvent } from "react";
import {
  GEARBOX_PACKAGE_OPTIONS,
  GEARBOX_STOPS,
  GEARLESS_STOPS,
  isSupportedStop,
} from "@/lib/price-manager/constants";
import { formatNumber } from "@/lib/price-manager/format";
import {
  changeCapacity,
  changeStops,
  getGearlessPackageOptions,
  switchMotor,
} from "@/lib/price-manager/gearless-rules";
import type { Capacity, MotorType, PackageId, QuoteSettings } from "@/lib/price-manager/types";
import { SelectField } from "@/components/ui/select-field";

interface ElevatorFiltersProps {
  settings: QuoteSettings;
  disabled: boolean;
  onChange: (patch: Partial<QuoteSettings>) => void;
  onBuildList: () => void;
}

export function ElevatorFilters({
  settings,
  disabled,
  onChange,
  onBuildList,
}: ElevatorFiltersProps) {
  const gearless = settings.motor === "gearless";
  const stopValues = gearless ? GEARLESS_STOPS : GEARBOX_STOPS;
  const stopOptions = stopValues.map((stop) => ({
    value: stop,
    label: `آسانسور ${formatNumber(stop)} توقف`,
  }));
  const capacityOptions = gearless
    ? [
        { value: "8", label: "۸ نفر" },
        { value: "13", label: "۱۳ نفر" },
      ]
    : [
        { value: "4-6", label: "۴ تا ۶ نفر" },
        { value: "8", label: "۸ نفر" },
      ];
  const packageOptions = gearless
    ? getGearlessPackageOptions(settings.capacity, settings.stops)
    : GEARBOX_PACKAGE_OPTIONS;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onBuildList();
  }

  return (
    <form
      onSubmit={handleSubmit}
      dir="rtl"
      aria-label="انتخاب مشخصات آسانسور"
      className="mt-[18px] h-[226px] w-[780px] rounded-[26px] bg-white px-[44px] pt-[19px] pb-[16px] text-brand shadow-[0_10px_28px_rgba(2,33,70,0.08)]"
    >
      <h2 className="mb-[12px] text-right text-[20px] font-black leading-7">
        چه آسانسوری می‌خواهید؟
      </h2>
      <fieldset disabled={disabled} className="min-w-0">
        <div className="grid grid-cols-2 gap-x-[28px] gap-y-[10px]">
          <SelectField
            compact
            id="passenger-capacity"
            label="ظرفیت نفرات"
            value={settings.capacity}
            options={capacityOptions}
            onChange={(value) => onChange(changeCapacity(settings, value as Capacity))}
          />
          <SelectField
            compact
            id="motor-type"
            label="نوع موتور آسانسور"
            value={settings.motor}
            options={[
              { value: "gearbox", label: "آسانسور گیربکس" },
              { value: "gearless", label: "آسانسور گیرلس" },
            ]}
            onChange={(value) => onChange(switchMotor(settings, value as MotorType))}
          />
          <SelectField
            compact
            id="stop-count"
            label="تعداد توقف"
            value={settings.stops}
            options={stopOptions}
            onChange={(value) => {
              const stops = Number(value);
              if (isSupportedStop(stops)) onChange(changeStops(settings, stops));
            }}
          />
          <SelectField
            compact
            id="package-type"
            label="نوع پکیج"
            value={settings.pack}
            options={packageOptions}
            onChange={(pack) => onChange({ pack: pack as PackageId, excluded: [] })}
          />
        </div>
        <button type="submit" className="sr-only">ساختن لیست</button>
      </fieldset>
    </form>
  );
}
