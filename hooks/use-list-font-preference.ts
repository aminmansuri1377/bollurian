"use client";

import { useCallback, useState } from "react";

/** UI-only preference: kept outside quote/domain settings so pricing and backup schemas never change. */
export function useListFontPreference() {
  const [listBold, setListBold] = useState(false);

  const toggleListBold = useCallback(() => {
    setListBold((current) => !current);
  }, []);

  return { listBold, toggleListBold };
}
