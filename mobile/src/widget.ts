import { Capacitor, registerPlugin } from "@capacitor/core";
import { translator, type Lang } from "@/lib/i18n";
import type { Trip } from "@/lib/types";
import { personOn } from "@/lib/usePerson";
import { widgetStops } from "@/lib/widget";

/** WidgetPlugin.java. */
const Widget = registerPlugin<{
  set(options: { stops: string; navigate: string; empty: string }): Promise<void>;
  takeTapped(): Promise<{ tripId?: string; day?: number }>;
  addListener(event: "open", listener: () => void): Promise<{ remove: () => Promise<void> }>;
}>("Widget");

/** The phone has the widget. */
export const hasWidget = () => Capacitor.isNativePlatform();

/** Gives the home screen widget the stops to come. */
export async function syncWidget(trips: Trip[], lang: Lang): Promise<void> {
  if (!hasWidget()) return;
  const t = translator(lang);
  try {
    await Widget.set({ stops: JSON.stringify(widgetStops(trips, lang, new Date(), personOn)), navigate: t("phoneDay.navigateShort"), empty: t("phoneDay.widgetEmpty") });
  } catch (err) {
    console.warn("Could not update the widget:", err);
  }
}

/** Tapping the widget opens its stop's day. */
export function onWidgetTap(open: (tripId: string, day?: number) => void): () => void {
  if (!hasWidget()) return () => undefined;
  const receive = () =>
    void Widget.takeTapped()
      .then(({ tripId, day }) => tripId && open(tripId, day))
      .catch((err) => console.warn("Could not open the widget's day:", err));
  receive();
  const handle = Widget.addListener("open", receive);
  return () => void handle.then((h) => h.remove());
}
