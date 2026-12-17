export default function SantaHat() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 128 112"
      className="pointer-events-none absolute -right-5 -top-7 z-10 h-[76px] w-[84px] -rotate-[8deg] drop-shadow-[0_5px_5px_rgba(0,0,0,0.45)] sm:-right-7 sm:-top-9 sm:h-[92px] sm:w-[102px]"
      focusable="false"
    >
      <defs>
        <linearGradient id="santa-hat-red" x1="29" y1="15" x2="96" y2="78" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ff3445" />
          <stop offset="1" stopColor="#c90020" />
        </linearGradient>
        <linearGradient id="santa-hat-fur" x1="38" y1="47" x2="91" y2="82" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#e7edf4" />
        </linearGradient>
      </defs>
      <path
        d="M13 66C22 42 43 18 72 8c13-5 25 1 29 13 4 12-2 24 0 36 2 9 8 15 16 21-8 8-19 10-30 5-25-11-48-16-74-7Z"
        fill="url(#santa-hat-red)"
        stroke="#8f0018"
        strokeWidth="2"
      />
      <path
        d="M12 60c8-8 18-12 30-12 21 0 43 11 67 28-2 10-8 16-17 15-5 0-9-3-13-6-18-12-38-18-57-15-7 1-12-3-10-10Z"
        fill="url(#santa-hat-fur)"
        stroke="#d9e0e8"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M110 77c8 1 14 8 13 16-1 8-8 13-16 12-8-1-13-8-12-16 1-8 7-13 15-12Z" fill="#f7f9fc" stroke="#d9e0e8" strokeWidth="2" />
      <path d="M20 60c8-5 15-7 23-6" fill="none" stroke="#fff" strokeLinecap="round" strokeOpacity=".45" strokeWidth="3" />
    </svg>
  );
}
