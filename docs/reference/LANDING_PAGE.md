# Landing Page Design Guide

> **Location:** `src/pages/LandingPage.tsx`, `src/components/features/landing/`

## Design System

### Brand Colors

```css
Coral:     #EE6C4D   /* buttons, accents */
Peach:     #F9A88F   /* second colour in the background blurs */
Cream:     #F7F2E9   /* surfaces */
Charcoal:  #2A2828   /* dark hero, headings */
Page:      #FFFEFA
```

### Typography

```css
/* Headings */
Hero:        text-5xl md:text-6xl lg:text-7xl font-bold
Section:     text-3xl md:text-4xl font-bold
Subsection:  text-xl md:text-2xl font-semibold

/* Body */
Large:       text-lg md:text-xl
Regular:     text-base
Small:       text-sm

/* Font Stack */
font-family: 'Urbanist', sans-serif;
```

### Spacing System

```css
/* Section padding */
Section:   py-16 md:py-24 lg:py-32
Container: px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto

/* Element spacing */
Between sections: space-y-16 md:space-y-24
Within sections:  space-y-8 md:space-y-12
Card padding:     p-6 md:p-8
```

## Page Structure

The page's root has `zoom: 0.95`, so 100% looks like 95% browser zoom did (it read large beside Linear and similar sites). `zoom` scales px and rem alike; measure in screenshots, not CSS values.

| Section | Component | Says |
|---------|-----------|------|
| Hero | `HeroSection` | "Quote faster. Manage every project. Run your business smarter." (James's wording), over the real dashboard |
| Features | `FeatureSection` | Text tabs with a coral underline above the matching full-app screen, which crossfades: Quoting, Project Management, Analytics; billing is only mentioned. The screens share their edges with the hero image |
| Impact | `ImpactSection` | Published industry figures (each with its source) beside Qwohter's own results |
| Use cases | `IndustrySection` | Industries |
| Pricing | `PricingPlanSection` | One price |

The problem is scattered spreadsheets and teams in different tools. Say each thing once: a section that repeats another should go.

A signed-in visitor sees their initials (`LandingAccount`) in place of **Sign In**: a menu with **Go to App** (through `/sign-in`, which redirects) and **Sign out**, which leaves them on the page; the phone menu says **Go to App**. Every button is **Request a Demo** (`/demo`); accounts are by invitation, so nothing offers a trial or sign-up.
Don't add testimonials or customer logos until real ones exist. Every figure needs a source: a published study, or our own
records for results under "With Qwohter".

## Component Patterns

### Hero Section

```tsx
<section className="relative pt-20 pb-16 md:pt-32 md:pb-24 overflow-hidden">
  {/* Background gradient */}
  <div className="absolute inset-0 bg-gradient-to-br from-blue-50 via-white to-orange-50" />

  <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
    <div className="grid lg:grid-cols-2 gap-12 items-center">
      {/* Text content */}
      <div>
        <h1 className="text-5xl md:text-6xl font-bold text-gray-900">
          {/* Animated headline */}
        </h1>
        <p className="mt-6 text-xl text-gray-600">
          {/* Subheadline */}
        </p>
        <div className="mt-8 flex gap-4">
          {/* CTAs with magnetic hover */}
        </div>
      </div>

      {/* Dashboard preview */}
      <div className="relative">
        <img src="/images/landing/app-dashboard.webp" alt="Dashboard" />
      </div>
    </div>
  </div>
</section>
```

### Feature Card (Alternating)

```tsx
<section className="py-16 md:py-24">
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
    {/* Odd: text left, image right */}
    <div className="grid lg:grid-cols-2 gap-12 items-center">
      <div className="order-2 lg:order-1">
        <span className="text-orange-500 font-semibold">Feature Label</span>
        <h3 className="mt-2 text-3xl font-bold">Feature Headline</h3>
        <p className="mt-4 text-gray-600">Feature description...</p>
      </div>
      <div className="order-1 lg:order-2">
        <img src="/images/landing/feature-X.svg" alt="Feature" />
      </div>
    </div>

    {/* Even: image left, text right (reverse order classes) */}
  </div>
</section>
```

### Stat Card (3D Tilt)

```tsx
const StatCard = ({ value, label, suffix = '' }) => {
  const tiltRef = useCardTilt(10);

  return (
    <div
      ref={tiltRef}
      className="bg-white rounded-2xl p-8 shadow-lg border border-gray-100"
    >
      <div className="text-4xl md:text-5xl font-bold text-gray-900">
        {value}{suffix}
      </div>
      <div className="mt-2 text-gray-600">{label}</div>
    </div>
  );
};
```

### CTA Button (Magnetic)

```tsx
const MagneticCTA = ({ children, primary = true }) => {
  const ref = useMagneticHover(0.4);

  return (
    <button
      ref={ref}
      onClick={(e) => rippleEffect(e.currentTarget, e)}
      className={cn(
        "px-8 py-4 rounded-full font-semibold transition-all",
        primary
          ? "bg-orange-500 text-white hover:bg-orange-600 shadow-lg"
          : "bg-white text-gray-900 border border-gray-200 hover:border-gray-300"
      )}
    >
      {children}
    </button>
  );
};
```

## Animation Library

**Location:** `src/utils/animations.ts`, `src/hooks/useAnimations.ts`

### Available Hooks

| Hook | Purpose | Parameters |
|------|---------|------------|
| `useFadeInUp(delay)` | Fade in with upward motion | delay (ms) |
| `useFadeInScale(delay)` | Fade in with scale | delay (ms) |
| `useMagneticHover(strength)` | Cursor-following effect | 0-1 |
| `useCardTilt(maxTilt)` | 3D tilt on hover | degrees |
| `useFloat()` | Continuous levitation | - |
| `usePulse()` | Attention pulse | - |
| `useRevealText(delay)` | Word-by-word reveal | delay (ms) |

### Available Functions

```typescript
// Entrance
fadeInUp(element, delay)
fadeInScale(element, delay)
slideInRight(element, delay)
slideInLeft(element, delay)

// Continuous
pulse(element)
breathe(element)
float(element)

// Interactive
magneticHover(element, strength)
scaleOnHover(element, scale)
cardTilt(element, maxTilt)
rippleEffect(element, event)

// Utility
animateCounter(element, endValue, duration, suffix)
animateOnScroll(element, animFn, threshold)
```

### Usage Examples

```tsx
// Fade in on mount
const FadeInComponent = () => {
  const ref = useFadeInUp(200);
  return <div ref={ref}>Content</div>;
};

// 3D tilt card
const TiltCard = () => {
  const ref = useCardTilt(12);
  return <div ref={ref}>Card content</div>;
};

// Scroll-triggered animation
useEffect(() => {
  const cleanup = animateOnScroll(
    '.feature-card',
    (el) => fadeInUp(el, 0),
    0.2
  );
  return cleanup;
}, []);
```

## Product Images

`public/images/landing/app-*.webp` are the real app on made-up data. Retake them when the app's look changes:

```bash
npm run dev:local
npx vite-node scripts/landing-shots.ts http://localhost:<port>
```

The script answers every backend call itself, so it reads no database, and prices come from the app's own pricing code.

### SVG Best Practices

```tsx
// Responsive SVGs
<img
  src="/images/landing/app-dashboard.webp"
  alt="Dashboard Preview"
  className="w-full h-auto"
  loading="lazy"
/>

// Inline for animations (if needed)
<svg className="w-6 h-6" viewBox="0 0 24 24">
  {/* paths */}
</svg>
```

## Responsive Design

The marketing site was originally pixel-designed for a single 1440px viewport.
It is now fluid across mobile, tablet, and desktop. Two rules keep it that way.

### 1. Use the fluid type scale, not fixed pixel sizes

Defined in `tailwind.config.ts`. Each `clamp()` reaches its maximum around
1280px. These are the original sizes; smaller scales were tried on 2026-12-07 and James chose these.

| Class | Range | Use for |
|-------|-------|---------|
| `text-fluid-sm` | 14 → 16px | Nav links, button labels |
| `text-fluid-base` | 16 → 18px | Body copy |
| `text-fluid-lg` | 18 → 22px | Lead paragraphs |
| `text-fluid-xl` | 20 → 28px | Card headings |
| `text-fluid-2xl` | 24 → 42px | Section taglines |
| `text-fluid-3xl` | 28 → 52px | Section headings |
| `text-fluid-hero` | 32 → 60px | Hero headline |

Pair headings with `text-balance` and body copy with `text-pretty`.

### 2. Use `SectionContainer` for section gutters

`src/components/features/landing/SectionContainer.tsx` provides the standard
stepped gutter (`px-5` → `px-[200px]`) and capped content width. Do not
reintroduce fixed paddings like `px-[180px]` or `px-[10.4vw]` — those require
~1350px of viewport and clip everything below it.

### Breakpoints

```css
xs:  480px   /* Large phone */
sm:  640px   /* Mobile landscape */
md:  768px   /* Tablet — nav switches from sheet to inline pill */
lg:  1024px  /* Desktop */
xl:  1280px  /* Full desktop nav (logo / pill / Sign In + CTA) */
2xl: 1536px  /* Extra large */
```

For JS-side decisions needing a real tablet tier, use `useBreakpoint()`
(`src/hooks/useBreakpoint.ts`), which returns `mobile | tablet | desktop`.
`useIsMobile()` is a binary 768px check and cannot express tablet.

### Navigation

`LandingNav` renders three layouts:

- **< md** — logo + hamburger; full menu in a slide-over `Sheet`
- **md–xl** — logo + condensed inline pill + demo CTA
- **xl+** — the full desktop design

`ContactNavigation` and `DemoNavigation` keep the logo and Sign In reachable on
mobile and hide only the link row.

### Gotchas that caused past breakage

- **`whitespace-nowrap` on headings** — forces a single line that cannot fit.
- **`flex-[0_0_auto]` on a wrapping container** — blocks `flex-wrap` from
  shrinking, so the row overflows instead of wrapping.
- **`inline-flex` on a full-width row** — sizes to content, not the parent.
- **`overflow-hidden` wrappers** — these hide the symptom. Breakage shows up as
  silently cropped content, never a scrollbar, so always test at real widths.
- **Decorative blurs** — size them in `vw`/`%`, not fixed px like `w-[2093px]`.
- **Tap targets** — minimum 44px on touch viewports (`min-h-[44px] md:min-h-0`).

### Regression guard

```bash
npm run test:responsive
```

`tests/responsive-layout.spec.ts` asserts zero horizontal overflow and no
clipped elements across `/`, `/demo`, and `/contact-us` at 375 / 430 / 768 /
1024 / 1280 / 1440px, plus that the mobile menu opens and the hero headline
wraps. Run it after any landing page change.

## Performance

### Image Optimization

```tsx
// Lazy load below-fold images
<img loading="lazy" src="..." />

// Preload critical hero image
<link rel="preload" href="/images/landing/app-dashboard.webp" as="image" />
```

### Animation Performance

```typescript
// Respect reduced motion preference
const prefersReducedMotion = window.matchMedia(
  '(prefers-reduced-motion: reduce)'
).matches;

if (!prefersReducedMotion) {
  // Run animations
}
```

### Lighthouse Targets

- Performance: > 90
- Accessibility: > 95
- Best Practices: > 90
- SEO: > 95

## Key Files

- `src/pages/LandingPage.tsx` - Landing page composition
- `src/components/features/landing/` - All marketing sections
- `src/components/features/landing/LandingNav.tsx` - Responsive nav + mobile sheet
- `src/components/features/landing/SectionContainer.tsx` - Shared responsive container
- `src/hooks/useBreakpoint.ts` - mobile/tablet/desktop tier hook
- `src/utils/animations.ts` - Animation functions (anime.js)
- `src/hooks/useAnimations.ts` - React animation hooks
- `public/images/landing/` - Product images
- `tests/responsive-layout.spec.ts` - Responsive regression guard

## Animation Timing Guide

| Speed | Duration | Use For |
|-------|----------|---------|
| Fast | 200-300ms | Button hovers, micro-interactions |
| Medium | 400-600ms | Card entrances, fade transitions |
| Slow | 800-1200ms | Text reveals, section entrances |

## Accessibility

- All images have descriptive `alt` text
- Color contrast meets WCAG AA standards
- Focus states on all interactive elements
- Keyboard navigable
- Respects `prefers-reduced-motion`
