import Image from "next/image";
import { CalendarDays, Camera, Clapperboard, ListChecks } from "lucide-react";
import { BrandWordmark } from "@/components/ui";

const FEATURES = [
  { label: "Tasks", icon: ListChecks, position: "left-[2%] top-[18%]" },
  { label: "Calendar", icon: CalendarDays, position: "right-[0%] top-[8%]" },
  { label: "Content", icon: Clapperboard, position: "left-[0%] bottom-[16%]" },
  { label: "Equipment", icon: Camera, position: "right-[2%] bottom-[24%]" },
];

function Brand() {
  return (
    <>
      <Image src="/kagum-mark.png" alt="" width={40} height={40} className="h-9 w-9 shrink-0 object-contain" />
      <span className="text-lg font-bold leading-none">
        <BrandWordmark />
      </span>
    </>
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="kagum-auth-page flex min-h-dvh flex-col">
      <div className="kagum-auth-decor hidden lg:block" aria-hidden>
        <span className="kagum-blob" />
        <span className="kagum-quarter" />
        <span className="kagum-stripe-red" />
        <span className="kagum-stripe-dark" />
        <span className="kagum-ring" />
        <span className="kagum-dots kagum-dots-left" />
        <span className="kagum-dots kagum-dots-right" />
      </div>

      {/* Phone: a red brand header that the form card overlaps. */}
      <div className="kagum-auth-hero px-5 pb-16 pt-5 text-white lg:hidden">
        <p className="relative z-10 inline-flex items-center gap-2 rounded-full bg-surface py-1.5 pl-2 pr-4 text-text">
          <Brand />
        </p>
        <div className="relative z-10 mx-auto mt-5 flex max-w-[26rem] items-center justify-between gap-3">
          <p className="text-[23px] font-extrabold leading-[1.2] tracking-tight">
            Work together,
            <br />
            stay on track.
          </p>
          <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-full border-4 border-white bg-[#f8f3f1] shadow-[0_16px_30px_-10px_rgb(40_0_0/50%)]">
            <Image src="/auth-workspace.png" alt="" fill priority sizes="200px" className="scale-[1.35] object-cover object-[50%_45%]" />
          </div>
        </div>
      </div>

      <header className="relative z-10 mx-auto hidden w-full max-w-6xl items-center justify-between gap-3 px-8 py-4 lg:flex">
        <h1 className="flex items-center gap-2.5">
          <Brand />
        </h1>
        <p className="rounded-full bg-surface px-4 py-2 text-xs font-semibold text-muted shadow-[var(--shadow-card)]">KAGUM Advance Group</p>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 content-start items-center px-4 pb-6 lg:grid-cols-[1.15fr_1fr] lg:content-center lg:gap-12 lg:px-8 lg:pb-8">
        <section className="hidden flex-col items-center text-center lg:flex">
          <h2 className="text-[44px] font-extrabold leading-[1.1] tracking-tight">
            Work together,
            <br />
            <span className="kagum-auth-underline whitespace-nowrap text-primary">stay on track.</span>
          </h2>
          <div className="relative mt-4 w-full max-w-[min(30rem,56vh)]">
            <div className="kagum-auth-halo" aria-hidden />
            <Image src="/auth-workspace.png" alt="" width={1024} height={1130} priority sizes="480px" className="kagum-auth-art relative h-auto w-full" />
            <ul aria-hidden>
              {FEATURES.map(({ label, icon: Icon, position }, index) => (
                <li key={label} className={`kagum-auth-chip absolute ${position}`} style={{ animationDelay: `${index * -1.3}s` }}>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-white">
                    <Icon size={14} />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="relative -mt-10 mx-auto w-full max-w-[26rem] rounded-[32px] bg-surface p-6 shadow-[0_30px_80px_-35px_rgb(110_30_20/45%)] sm:p-9 lg:mt-0">
          {children}
        </section>
      </main>
    </div>
  );
}
