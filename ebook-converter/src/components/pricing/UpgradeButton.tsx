"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface UpgradeButtonProps {
  planId: string;
  hasVariantId: boolean;
  label: string;
}

export default function UpgradeButton({ planId, hasVariantId, label }: UpgradeButtonProps) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleUpgrade = async () => {
    // No Lemon Squeezy variant configured -> route to the Alipay AI Pay checkout.
    if (!hasVariantId) {
      router.push(`/checkout?plan=${encodeURIComponent(planId)}`);
      return;
    }
    if (loading) return;
    setLoading(true);
    try {
      // Resolve the logged-in user's email so the checkout can carry it through
      // to Lemon Squeezy (custom_data) and the webhook can link the plan back.
      let email = "";
      try {
        const meRes = await fetch("/api/auth/me");
        if (meRes.ok) {
          const me = await meRes.json();
          email = me.email || "";
        }
      } catch {
        email = "";
      }

      if (!email) {
        // Not signed in — send to auth so we have an email to link the plan to.
        window.location.href = "/auth?redirect=" + encodeURIComponent(window.location.pathname);
        return;
      }

      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, email }),
      });

      const result = await response.json();

      if (result.checkoutUrl) {
        window.location.href = result.checkoutUrl;
      } else if (result.success) {
        alert(result.message);
      } else {
        alert(result.error || "Something went wrong");
      }
    } catch (error) {
      console.error("Checkout error:", error);
      alert("Failed to start checkout");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleUpgrade}
      disabled={loading}
      className={"w-full rounded-lg px-4 py-3 text-sm font-semibold transition-colors" + (planId === "pro" ? " bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-400" : " bg-gray-100 text-gray-900 hover:bg-gray-200 disabled:bg-gray-100")}
    >
      {loading ? "Please wait…" : !hasVariantId ? (planId === "api" ? label : "Upgrade with Alipay") : label}
    </button>
  );
}