import Image from 'next/image';

export default function ApplewoodLogo({ className }: { className: string }) {
  return (
    <>
      <svg
        width="0"
        height="0"
        className="applewood-logo-filter"
        aria-hidden="true"
      >
        <defs>
          <filter
            id="applewood-logo-cutout"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feColorMatrix
              type="matrix"
              values="
            1 0 0 0 0
            0 1 0 0 0
            0 0 1 0 0
            -.26 -.52 -.26 1.04 0"
            />
            <feComponentTransfer>
              <feFuncA type="linear" slope="2" intercept="-.06" />
            </feComponentTransfer>
          </filter>
          <filter
            id="applewood-logo-on-dark"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feColorMatrix
              type="matrix"
              values="
            .78 0 0 0 .30
            0 .78 0 0 .25
            0 0 .78 0 .28
            -.26 -.52 -.26 1.04 0"
            />
            <feComponentTransfer>
              <feFuncA type="linear" slope="2" intercept="-.06" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>
      <Image
        className={className}
        src="/images/applewood-logo.png"
        alt="Applewood Medical Centre"
        width={637}
        height={239}
        priority
      />
    </>
  );
}
