"use client";

import { useState } from "react";
import Dashboard, { type DashboardData } from "./Dashboard";
import Chatbot from "./Chatbot";

/** Split-view: dashboard a la izquierda, chat colapsable a la derecha (drawer en móvil). */
export default function Shell({ data }: { data: DashboardData }) {
  const [chatOpen, setChatOpen] = useState(false);
  return (
    <div className="flex min-h-screen">
      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8">
        <Dashboard data={data} logoSrc={null} focusRequest={null} chatOpen={chatOpen} onToggleChat={() => setChatOpen((o) => !o)} />
      </main>
      <Chatbot open={chatOpen} onClose={() => setChatOpen(false)} />
    </div>
  );
}
