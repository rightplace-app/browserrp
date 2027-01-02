// What "Desktop", "Tablet" and "Mobile" offer: the screen of a device in CSS pixels, held upright (a desktop: as it stands).
// Looked up on 2026-12-30: yesviz.com, madegooddesigns.com, screensizechecker.com and Apple's own pages; where a new model has
// no published value, its pixels divided by its scale (Galaxy Tab S11: GSMArena's pixels, 2027-01-02, by an assumed scale of 2).
import type { PageSize } from "./size.js";

export type DeviceKind = "desktop" | "tablet" | "mobile";
export interface Device { name: string; width: number; height: number }

export const DEVICES: Readonly<Record<DeviceKind, readonly Device[]>> = {
  desktop: [
    { name: "Laptop, small", width: 1366, height: 768 },
    { name: "MacBook Air 13″", width: 1470, height: 956 },
    { name: "MacBook Pro 14″", width: 1512, height: 982 },
    { name: "MacBook Air 15″", width: 1710, height: 1107 },
    { name: "MacBook Pro 16″", width: 1728, height: 1117 },
    { name: "Full HD", width: 1920, height: 1080 },
    { name: "iMac 24″", width: 2240, height: 1260 },
    { name: "QHD", width: 2560, height: 1440 },
  ],
  tablet: [
    { name: "iPad mini", width: 744, height: 1133 },
    { name: "Galaxy Tab S11", width: 800, height: 1280 },
    { name: "iPad, iPad Air 11″", width: 820, height: 1180 },
    { name: "iPad Pro 11″", width: 834, height: 1210 },
    { name: "Galaxy Tab S11 Ultra", width: 924, height: 1480 },
    { name: "Galaxy Z Fold7, open", width: 984, height: 1092 },
    { name: "iPad Air 13″", width: 1024, height: 1366 },
    { name: "iPad Pro 13″", width: 1032, height: 1376 },
  ],
  mobile: [
    { name: "Galaxy S26", width: 360, height: 780 },
    { name: "Galaxy Z Flip7", width: 360, height: 840 },
    { name: "iPhone SE", width: 375, height: 667 },
    { name: "iPhone 17e", width: 390, height: 844 },
    { name: "iPhone 17, 17 Pro, 18 Pro", width: 402, height: 874 },
    { name: "Galaxy S26+, S26 Ultra", width: 412, height: 891 },
    { name: "Pixel 10", width: 412, height: 924 },
    { name: "iPhone Air", width: 420, height: 912 },
    { name: "iPhone 17/18 Pro Max", width: 440, height: 956 },
  ],
};

const KINDS = Object.keys(DEVICES) as DeviceKind[];
const same = (device: Device, size: PageSize) => device.width === size.width && device.height === size.height;

/** The device whose size this is, and where it is offered. */
export function deviceOf(size: PageSize): { kind: DeviceKind; device: Device } | null {
  for (const kind of KINDS) {
    const device = DEVICES[kind].find((one) => same(one, size));
    if (device) return { kind, device };
  }
  return null;
}
