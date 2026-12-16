"use client";
import { useState } from "react";
import VisibilityControl from "@/app/admin/visibility-control";
import { setFeedVisibility } from "@/app/admin/feed-actions";
import type { Visibility } from "@/lib/visibility";

export default function FeedVisibilityControl({
  id,
  value,
  title,
}: {
  id: string;
  value: Visibility;
  title: string;
}) {
  const [v, setV] = useState(value);
  return (
    <VisibilityControl
      label={title}
      value={v}
      onSelect={(next) => {
        setV(next);
        void setFeedVisibility(id, next);
      }}
    />
  );
}
