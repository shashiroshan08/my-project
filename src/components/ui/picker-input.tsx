"use client";
import type { InputHTMLAttributes } from "react";
import { Input } from "./input";

/** Prefer the browser/OS picker; keep native input and keyboard fallback. */
export function PickerInput({ onClick, type, ...props }: InputHTMLAttributes<HTMLInputElement> & { type: "date" | "time" | "month" }) {
  return <Input {...props} type={type} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    try { event.currentTarget.showPicker?.(); }
    catch { /* Browsers without showPicker still expose their native control. */ }
  }} />;
}
