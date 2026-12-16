import { Suspense } from "react";
import Booking from "../../components/Booking";

export const metadata = { title: "Reserva · Up Walking Tour · Caminando PTY" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Booking />
    </Suspense>
  );
}
