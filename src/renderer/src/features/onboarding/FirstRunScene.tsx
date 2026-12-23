import { AppLogo } from "@openbot/brand";
import { avatarHeadColor } from "@openbot/ui/bloub-avatar";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { createMemo, createUniqueId, For, Show } from "solid-js";
import type { FirstRunChatStep, OnboardingFocus } from "./first-run-profile";
import type { FirstRunSpecialist } from "./first-run-specialists";

interface FirstRunSceneProps {
  step: FirstRunChatStep;
  name: string;
  focus: OnboardingFocus | undefined;
  crew: readonly FirstRunSpecialist[];
  joined: (seed: string) => boolean;
}

const route = {
  plan: { stage: 0, x: 42, y: 41, scale: 1 },
  connect: { stage: 0.7, x: 46, y: 38, scale: 0.98 },
  work: { stage: 1.5, x: 50, y: 35, scale: 0.95 },
  name: { stage: 3.5, x: 53, y: 36, scale: 1.03 },
  topic: { stage: 6.5, x: 46, y: 40, scale: 0.98 },
  phone: { stage: 8.5, x: 50, y: 38, scale: 1.02 },
  agents: { stage: 11, x: 40, y: 37, scale: 1.04 },
} satisfies Record<FirstRunSceneProps["step"], { stage: number; x: number; y: number; scale: number }>;

function svgResource() {
  const id = `flight-${createUniqueId()}`;
  return { id, href: `#${id}`, paint: `url(#${id})` };
}

interface BalloonFabric {
  envelope: ReturnType<typeof svgResource>;
  silk: ReturnType<typeof svgResource>;
}

function seededNoise(seed: number) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

function Grain() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 192;
  const ctx = tile.getContext("2d");
  if (!ctx) return null;
  const pattern = ctx.createImageData(tile.width, tile.height);
  const rand = seededNoise(375);
  for (let i = 0; i < pattern.data.length; i += 4) {
    const value = Math.floor(rand() * 256);
    pattern.data[i] = value;
    pattern.data[i + 1] = value;
    pattern.data[i + 2] = value;
    pattern.data[i + 3] = 255;
  }
  ctx.putImageData(pattern, 0, 0);
  return <div class="scene-grain" style={{ "background-image": `url(${tile.toDataURL()})` }} />;
}

function forestBank(start: number, end: number, width: number, size: number, seed: number) {
  const rand = seededNoise(seed);
  let edge = `M-8 ${end + 26}`;
  let trees = "";
  for (let x = -6; x <= width; x += (0.03 + 0.06 * rand()) * size) {
    const t = x / width;
    const rise = t + (0.06 * Math.sin(t * 11) + 0.028 * Math.cos(t * 19)) * (1 - t);
    const y = start + rise * (end - start) + rand() * 3;
    const height = size * (1 - t ** 2) * (0.14 + 0.91 * rand() ** 3);
    const trunk = (xOffset: number, length: number) =>
      `${(x + xOffset * height).toFixed(1)} ${(y - height * (1 - length)).toFixed(1)}`;
    edge += `L${trunk(0, 1)}`;
    if (height < 2) continue;
    const boughs = Array.from({ length: 6 }, (_, index) => {
      const down = (index + 1) / 7 + rand() * 0.07;
      const breadth = (0.027 + index * 0.019) * (0.75 + rand() * 0.4);
      return { down, breadth };
    });
    let left = "";
    let right = "";
    for (const { down, breadth } of boughs) {
      left = `L${trunk(-breadth * 0.47, down - 0.04)}L${trunk(-breadth, down)}${left}`;
      right += `L${trunk(breadth, down)}L${trunk(breadth * 0.47, down - 0.04)}`;
    }
    trees += `M${trunk(0, 0)}${right}L${trunk(0.018, 1.04)}L${trunk(-0.018, 1.04)}${left}Z`;
  }
  return `${edge}L${width} ${end}l31 4-132 3-73 4-51 8L-8 ${end + 35}Z${trees}`;
}

function MorningSky() {
  const rand = seededNoise(20);
  const stars = Array.from({ length: 68 }, () => ({
    x: rand() * 1000,
    y: rand() * 470,
    r: 0.6 + rand() ** 3 * 2.2,
    brightness: 0.28 + rand() * 0.7,
  }));
  return (
    <>
      <svg
        aria-hidden="true"
        class="flight-stars"
        viewBox="0 0 1000 500"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        <For each={stars}>{(star) => <circle cx={star.x} cy={star.y} r={star.r} opacity={star.brightness} />}</For>
        <path d="M170 214q9-1 10-13 1 12 10 13-9 1-10 13-1-12-10-13M735 110q6-1 7-10 1 9 7 10-6 1-7 10-1-9-7-10M833 316q9-1 10-15 1 14 10 15-9 1-10 15-1-14-10-15" />
      </svg>
      <div class="flight-sun" />
      <svg
        aria-hidden="true"
        class="flight-clouds"
        viewBox="0 0 1000 660"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        <g class="flight-wisps">
          <path d="M-170 335Q-50 333 32 319T145 306Q174 304 193 310L215 309Q254 305 270 315L411 315Q359 322 288 324L-170 343ZM5 358L240 339L284 341L188 352Z" />
          <path d="M505 232L705 212Q720 199 760 201L794 191Q860 162 928 174Q940 156 999 158L1170 146V193ZM677 249L937 222L882 237Z" />
        </g>
        <g class="flight-cloudbank">
          <path d="M-160 456L-26 432Q21 406 69 415Q92 397 150 406L178 416Q220 407 242 424Q258 422 298 433L430 440L220 448L129 442L22 456ZM124 471L370 453L301 466ZM-85 385L79 378L54 384Z" />
          <path d="M541 401L695 388Q708 365 773 369Q803 348 854 356Q892 330 933 331Q979 310 1043 324L1170 318V391L937 388L843 398ZM640 432L993 399L1100 418ZM528 462L763 448L728 456Z" />
        </g>
        <g class="flight-birds" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">
          <path d="M695 337q12-4 18 2 3-10 14-13M789 319q9-4 15 0 2-7 12-10M757 355q8-1 13 3 3-7 12-8" />
        </g>
      </svg>
    </>
  );
}

function Valley() {
  const water = svgResource();
  const ridge = svgResource();
  const slope = svgResource();
  const rand = seededNoise(711);
  const lights = Array.from({ length: 176 }, () => {
    const t = rand();
    const x = 719 - 252 * Math.sin(t * 2.6) + (rand() - 0.5) * (70 + t * 307);
    return { x, y: 214 + t * 305, width: 3 + rand() ** 3 * 61, opacity: rand() * (0.94 - 0.45 * t) };
  });
  return (
    <svg aria-hidden="true" class="flight-valley" viewBox="0 0 1000 520" preserveAspectRatio="none">
      <defs>
        <linearGradient id={water.id} x2="0" y2="1">
          <stop stop-color="var(--flight-peach)" />
          <stop offset="0.5" stop-color="var(--flight-rose)" />
          <stop offset="1" stop-color="var(--flight-mid)" />
        </linearGradient>
        <linearGradient id={ridge.id} x2="0" y2="1">
          <stop stop-color="var(--flight-rose)" />
          <stop offset="1" stop-color="var(--flight-peach)" />
        </linearGradient>
        <linearGradient id={slope.id} x2="0" y2="1">
          <stop stop-color="var(--flight-mid)" />
          <stop offset="1" stop-color="var(--flight-dusk)" />
        </linearGradient>
      </defs>
      <path
        d="M-50 42L87 77L127 74L205 111L267 89L321 100L380 76L400 79L464 109L539 87L614 117L677 121L699 132L782 103L874 91L957 36L1040 41V226H-50Z"
        fill={ridge.paint}
      />
      <path
        d="M0 5L102 41L153 77L218 83L277 119L300 119L345 136L411 128L462 136L495 156L620 168L698 200L801 184L839 202L1000 196L1000 231H0Z"
        fill="var(--flight-heather)"
      />
      <path
        d="M1000 46L955 47L868 101L841 102L785 145L732 149L706 161L682 162L618 184L550 200L435 215L477 241L1000 232Z"
        fill="var(--flight-mid)"
      />
      <path d="M0 126L90 119L144 134L236 141L303 176L352 177L439 198L664 225H0Z" fill="var(--flight-mid)" />
      <path d="M0 213H1000V520H0Z" fill={water.paint} />
      <g fill="var(--scene-cream)">
        <For each={lights}>
          {(spark) => <rect x={spark.x} y={spark.y} width={spark.width} height="1.8" opacity={spark.opacity} />}
        </For>
      </g>
      <g fill={slope.paint}>
        <path d="M0 121L37 147L68 150L94 173L158 195L228 206L278 223L472 239L513 249L420 250L281 246L0 267Z" />
        <path d="M1000 154L904 187L858 199L829 226L770 238L734 241L700 252L656 255L608 264L791 265L1000 284Z" />
      </g>
      <g fill="var(--flight-dusk)">
        <path d={forestBank(205, 310, 535, 36, 735)} />
        <path d={forestBank(204, 274, 404, 27, 119)} transform="translate(1000 0) scale(-1 1)" />
      </g>
      <g fill="var(--flight-front)">
        <path d={forestBank(293, 425, 576, 70, 32)} />
        <path d={forestBank(251, 365, 552, 58, 91)} transform="translate(1000 0) scale(-1 1)" />
      </g>
      <g fill="var(--flight-pine)">
        <path d={forestBank(357, 525, 339, 158, 865)} />
        <path d={forestBank(332, 516, 458, 150, 34)} transform="translate(1000 0) scale(-1 1)" />
      </g>
    </svg>
  );
}

function Summits() {
  const ice = svgResource();
  const shadow = svgResource();
  const snow = svgResource();
  return (
    <svg aria-hidden="true" class="flight-summits" viewBox="0 0 1000 520" preserveAspectRatio="none">
      <defs>
        <linearGradient id={ice.id} x2="0" y2="1">
          <stop stop-color="var(--scene-blue)" />
          <stop offset="0.7" stop-color="var(--scene-lilac)" />
          <stop offset="1" stop-color="var(--flight-peach)" />
        </linearGradient>
        <linearGradient id={shadow.id} x2="0.1" y2="1">
          <stop stop-color="var(--flight-dusk)" />
          <stop offset="0.6" stop-color="var(--flight-violet)" />
          <stop offset="1" stop-color="var(--flight-rose)" />
        </linearGradient>
        <linearGradient id={snow.id} x2="0" y2="1">
          <stop stop-color="var(--scene-light)" />
          <stop offset="1" stop-color="var(--flight-peach)" />
        </linearGradient>
      </defs>
      <path
        d="M0 121L56 80L99 115L139 123L202 177L326 136L380 164L456 98L485 86L502 97L513 90L606 158L667 121L779 161L906 71L930 84L971 54L1000 76V521H0Z"
        fill={ice.paint}
      />
      <path
        d="M415 134L456 98L485 86L502 97L513 90L571 132L516 106L520 116L483 94L494 114L464 105L452 119L454 107Z M898 81L906 71L930 84L971 54L1000 76V95L978 71L983 85L967 69L943 88L929 89L908 80Z"
        fill="var(--scene-sky)"
      />
      <path
        d="M0 118L35 131L75 112L118 115L157 60L175 53L223 2L244 23L269 32L347 116L372 123L431 181L475 199L531 255L694 344L0 462Z"
        fill={ice.paint}
      />
      <path
        d="M0 118L35 131L75 112L118 115L157 60L175 53L223 2L205 76L230 106L219 113L255 167L236 158L257 219L318 283L396 322L0 449Z"
        fill={shadow.paint}
      />
      <path
        d="M80 138L157 60L175 53L223 2L244 23L269 32L347 116L372 123L431 181L348 139L363 159L304 107L316 142L253 59L259 88L235 57L223 76L213 54L192 104L194 69L161 95L176 70Z"
        fill={snow.paint}
      />
      <path
        d="M100 121L157 60L175 53L223 2L205 70L194 69L161 95L176 70Z M252 82L327 171L315 168L287 143L296 161L257 114Z M101 212L187 105L165 155L156 151Z"
        fill="var(--scene-sky)"
        opacity="0.7"
      />
      <path
        d="M390 329L557 210L584 178L607 169L667 103L697 114L723 92L771 77L819 31L890 96L935 100L1000 151V497H400Z"
        fill={shadow.paint}
      />
      <path
        d="M819 31L890 96L935 100L1000 151V314L904 197L870 178L868 151L829 122L813 93Z M667 103L697 114L684 170L669 141L603 219Z"
        fill={ice.paint}
      />
      <path
        d="M580 200L667 103L697 114L723 92L771 77L819 31L890 96L935 100L983 137L908 114L920 140L859 95L870 127L823 64L809 124L793 134L798 96L735 148L758 103L688 152L670 124L633 174L646 144Z"
        fill={snow.paint}
      />
      <path
        d="M735 148L758 103L688 152L697 114L723 92L771 77L819 31L798 96Z M735 172L771 141L742 210L733 198L664 257Z"
        fill="var(--scene-sky)"
        opacity="0.65"
      />
      <path
        d="M0 187L55 206L77 202L133 238L195 252L312 319L406 280L436 285L530 256L610 281L735 262L845 231L910 240L1000 197V520H0Z"
        fill={ice.paint}
      />
      <path
        d="M-50 150Q112 148 193 182L377 195L275 203L21 193ZM365 249L689 202L730 205L824 199L688 226ZM614 260L841 230Q942 196 1040 199V231L912 233Z"
        fill="var(--scene-cream)"
        opacity="0.54"
      />
    </svg>
  );
}

function CloudSea() {
  const haze = svgResource();
  const cloudEdge = svgResource();
  const cloudShade = svgResource();
  const puffs = svgResource();
  return (
    <svg aria-hidden="true" class="flight-sea" viewBox="0 0 1000 500" preserveAspectRatio="none">
      <defs>
        <linearGradient id={haze.id} x2="0" y2="1">
          <stop stop-color="var(--scene-cream)" />
          <stop offset="0.43" stop-color="var(--flight-peach)" />
          <stop offset="1" stop-color="var(--flight-rose)" />
        </linearGradient>
        <linearGradient id={cloudEdge.id} class="flight-cloud-edge" x2="0.12" y2="1">
          <stop stop-color="var(--flight-peach)" />
          <stop offset="0.6" stop-color="var(--flight-rose)" />
          <stop offset="1" stop-color="var(--flight-violet)" />
        </linearGradient>
        <linearGradient id={cloudShade.id} class="flight-cloud-shade" x2="0" y2="1">
          <stop stop-color="var(--flight-heather)" />
          <stop offset="1" stop-color="var(--flight-dusk)" />
        </linearGradient>
        <path
          id={puffs.id}
          d="M-60 57Q45 13 102 87Q146 86 168 120Q218 109 244 139Q259 136 277 151Q345 146 363 178Q432 167 479 208Q535 182 577 188Q588 168 626 172Q649 147 688 157Q724 118 778 125Q800 77 836 78Q856 51 894 53Q949-13 1070 24V608H-60Z"
        />
      </defs>
      <path
        d="M0 157Q83 104 179 158Q225 134 245 161Q312 122 339 144Q390 134 426 161Q446 148 484 162Q556 135 605 140Q615 130 644 132Q687 109 735 119Q789 114 809 128Q917 77 1000 96V504H0Z"
        fill={haze.paint}
      />
      <g class="flight-cloud-back">
        <use href={puffs.href} fill={haze.paint} />
        <path
          d="M-66 89Q10 51 44 87Q61 71 91 114Q163 119 171 146Q193 131 231 157Q226 153 212 151Q262 177 296 168Q317 188 375 198L334 191Q442 196 477 219Q546 198 578 209Q681 164 730 179Q778 143 817 126Q805 107 849 92Q921 96 943 70Q986 36 1054 57V550H-66Z"
          fill={cloudEdge.paint}
        />
        <path
          d="M-34 154Q44 137 88 168Q135 160 147 180Q212 175 239 214Q310 206 331 224L546 246L377 247L185 218Q111 194 43 219L-34 185Z M613 234L816 203Q852 165 873 170Q919 132 982 145L1060 117V171L907 211Z"
          fill="var(--flight-rose)"
          opacity="0.7"
        />
      </g>
      <g class="flight-cloud-front">
        <use href={puffs.href} transform="translate(1000 112) scale(-1 1)" fill={cloudEdge.paint} />
        <use href={puffs.href} transform="translate(1010 140) scale(-1 1)" fill={cloudShade.paint} opacity="0.72" />
        <path
          d="M-60 177Q33 129 78 228Q150 202 201 275Q245 264 280 307Q330 298 384 346L569 372Q662 363 711 338Q763 274 846 282Q868 248 908 241Q968 154 1060 212V551H-60Z"
          fill={cloudShade.paint}
        />
        <path
          d="M-42 246Q45 208 110 275Q182 257 211 329Q268 318 303 388Q371 359 436 410Q574 364 622 403Q667 359 717 370Q768 325 855 342Q912 258 1044 282V565H-42Z"
          fill="var(--flight-dusk)"
          opacity="0.56"
        />
      </g>
    </svg>
  );
}

function NightSky() {
  const ribbon = svgResource();
  const polar = svgResource();
  const northernLights = svgResource();
  const rand = seededNoise(72);
  const fields = [0.7, 1, 1.3, 1.7, 2.1].map((size, layer) => {
    let path = "";
    for (let i = 0; i < 215 - layer * 43; i++) {
      const x = rand() * 1000;
      const y = i % 2 ? rand() * 1000 : 780 - x * 0.68 + (rand() + rand() - 1) * 224;
      path += `M${Math.round(x)} ${Math.round(y)}h0.1`;
    }
    return { path, size, alpha: 0.3 + layer * 0.16 };
  });
  return (
    <>
      <div class="flight-night" />
      <svg
        aria-hidden="true"
        class="flight-starlight"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        <For each={fields}>
          {(field) => (
            <path
              d={field.path}
              opacity={field.alpha}
              stroke="currentColor"
              stroke-width={field.size * 2}
              stroke-linecap="round"
            />
          )}
        </For>
        <path
          class="flight-twinkle"
          d="M75 199q15-1 16-18 1 17 16 18-15 1-16 18-1-17-16-18M261 358q9-1 10-13 1 12 10 13-9 1-10 13-1-12-10-13M665 519q12-1 13-16 1 15 13 16-12 1-13 16-1-15-13-16M922 95q6-1 7-10 1 9 7 10-6 1-7 10-1-9-7-10M901 606q9-1 10-15 1 14 10 15-9 1-10 15-1-14-10-15M124 545q12-1 13-19 1 18 13 19-12 1-13 19-1-18-13-19"
        />
      </svg>
      <svg aria-hidden="true" class="flight-moon" viewBox="0 0 100 100" fill="currentColor">
        <path d="M45 3A48 48 0 1 0 97 55A41.5 41.5 0 0 1 45 3Z" />
      </svg>
      <svg aria-hidden="true" class="flight-aurora" viewBox="0 0 1000 800" preserveAspectRatio="none">
        <defs>
          <linearGradient id={ribbon.id} x1="0.32" x2="0.5" y2="1">
            <stop stop-color="var(--scene-blue)" stop-opacity="0" />
            <stop offset="0.48" stop-color="var(--openbot-credit-basic)" stop-opacity="0.25" />
            <stop offset="0.84" stop-color="var(--flight-turquoise)" stop-opacity="0.67" />
            <stop offset="1" stop-color="var(--flight-turquoise)" stop-opacity="0.12" />
          </linearGradient>
          <linearGradient id={polar.id} x1="0.45" x2="0.5" y2="1">
            <stop stop-color="var(--scene-lilac)" stop-opacity="0" />
            <stop offset="0.8" stop-color="var(--scene-lilac)" stop-opacity="0.66" />
            <stop offset="1" stop-color="var(--openbot-credit-max)" stop-opacity="0.2" />
          </linearGradient>
          <linearGradient id={northernLights.id} x1="0.4" x2="0.5" y2="1">
            <stop stop-color="var(--scene-blue)" stop-opacity="0" />
            <stop offset="0.63" stop-color="var(--openbot-credit-basic)" stop-opacity="0.09" />
            <stop offset="0.94" stop-color="var(--flight-turquoise)" stop-opacity="0.71" />
            <stop offset="1" stop-color="var(--scene-sky)" stop-opacity="0.83" />
          </linearGradient>
        </defs>
        <g class="flight-curtain">
          <path
            fill={polar.paint}
            d="M-50 13L360 54Q512 452 680 483Q742 497 714 571Q697 604 1072 452V628C718 685 583 607 606 553Q655 475 408 540Q232 594-50 306Z"
          />
          <path
            fill={ribbon.paint}
            d="M-80 120Q210 409 399 229L659 155Q492 410 515 533Q509 596 398 600C305 603 368 730-110 604Z"
          />
          <path
            fill={ribbon.paint}
            d="M718-100L1112 8V476Q816 405 747 569Q710 651 381 674Q684 596 680 529Q666 425 718-100Z"
          />
          <path fill={polar.paint} opacity="0.7" d="M920 70L1132 173V613Q806 552 592 711Q821 483 920 70Z" />
          <path
            fill={northernLights.paint}
            d="M-120 44L296 26Q365 362 493 488Q348 432 271 487C142 576 76 331-120 334Z"
          />
          <path
            fill={northernLights.paint}
            d="M625 100H1130V309C903 239 842 558 669 519Q767 479 721 445Q686 424 625 100Z"
          />
          <path
            fill={northernLights.paint}
            opacity="0.62"
            d="M517 320L687 192Q705 423 760 441Q690 437 718 477Q733 517 487 592Q608 526 517 320Z"
          />
        </g>
      </svg>
    </>
  );
}

function Orbit() {
  const ocean = svgResource();
  const limb = svgResource();
  const orbitSun = svgResource();
  const world = svgResource();
  const rand = seededNoise(98);
  const cities = Array.from({ length: 56 }, () => {
    const x = rand() * 1000;
    const y = 144 + (x - 500) ** 2 * 0.00029 + rand() ** 2 * 206;
    let path = "";
    for (let i = 0; i < 32; i++) {
      const dx = (rand() + rand() - 1) * 65;
      const dy = (rand() + rand() - 1) * 22;
      path += `M${Math.round(x + dx)} ${Math.round(y + dy + dx * 0.2)}h${Math.round(rand() ** 3 * 4)}`;
    }
    return <path d={path} opacity={rand() * 0.7 + 0.27} stroke-width={1 + rand() * 2.2} />;
  });
  return (
    <svg aria-hidden="true" class="flight-orbit" viewBox="0 0 1000 420" preserveAspectRatio="none">
      <defs>
        <linearGradient id={ocean.id} x1="0.65" x2="0.4" y2="1">
          <stop stop-color="var(--scene-blue)" />
          <stop offset="0.32" stop-color="var(--flight-deep)" />
          <stop offset="1" stop-color="var(--flight-void)" />
        </linearGradient>
        <linearGradient id={limb.id}>
          <stop stop-color="var(--scene-lilac)" />
          <stop offset="0.5" stop-color="var(--scene-sky)" />
          <stop offset="0.76" stop-color="var(--scene-cream)" />
          <stop offset="1" stop-color="var(--scene-blue)" />
        </linearGradient>
        <radialGradient id={orbitSun.id}>
          <stop stop-color="var(--scene-light)" />
          <stop offset="0.17" stop-color="var(--flight-peach)" stop-opacity="0.96" />
          <stop offset="0.43" stop-color="var(--openbot-provider-claude)" stop-opacity="0.51" />
          <stop offset="1" stop-color="var(--openbot-credit-max)" stop-opacity="0" />
        </radialGradient>
        <path id={world.id} d="M-100 204Q482 -14 1100 196V440H-100Z" />
      </defs>
      <use
        href={world.href}
        class="flight-halo"
        fill="var(--openbot-credit-basic)"
        stroke="var(--openbot-credit-basic)"
        stroke-width="52"
      />
      <circle class="flight-return" cx="750" cy="104" r="44" fill="var(--scene-cream)" />
      <use href={world.href} fill={ocean.paint} stroke={limb.paint} stroke-width="7" />
      <path
        d="M-18 202L55 161L137 152L165 155L326 116L404 115L444 128L500 126L627 144L569 150L601 159L564 171L421 166L389 177L315 164L318 178L359 178L343 203L245 219L193 249L87 238L40 257L-20 247ZM367 320L484 273L536 248L642 210L734 229L769 222L837 245L881 232L934 238L892 213L919 210L1000 235V303L920 282L831 273L735 281L656 270L602 290L648 311L571 309L503 350L341 391Z"
        fill="var(--flight-pine)"
        opacity="0.46"
      />
      <g fill="none" stroke="var(--flight-peach)" stroke-linecap="round">
        {cities}
      </g>
      <path
        d="M-50 264Q131 202 292 211L447 217L275 227Q209 245 102 254L280 250L-50 329ZM359 314L617 249L709 250L674 256L825 251L965 287L712 268L608 289L590 283Z M491 141Q853 141 1041 230L835 181L650 176L758 169Z M-15 194L325 121L191 158Z M46 380Q310 267 491 263L313 303L369 301Z"
        fill="var(--scene-blue)"
        opacity="0.34"
      />
      <g class="flight-return">
        <ellipse cx="751" cy="110" rx="305" ry="206" fill={orbitSun.paint} />
        <ellipse cx="750" cy="109" rx="329" ry="20" fill={orbitSun.paint} transform="rotate(8 750 109)" />
      </g>
    </svg>
  );
}

const constellations = {
  shop: ["34,46 28,106 132,106 126,46 34,46", "58,60 60,30 80,16 100,30 102,60"],
  social: ["28,50 62,50 118,18 118,98 62,66 28,66 28,50", "44,66 52,100 66,100", "134,40 142,58 134,76"],
  sales: ["18,16 18,106 144,106", "36,86 66,60 92,72 134,26", "112,26 134,26 134,48"],
  daily: ["22,58 80,14 138,58", "38,46 38,106 122,106 122,46", "68,106 68,76 92,76 92,106"],
  coding: ["56,33 21,59 56,87", "94,17 78,59 63,103", "101,33 138,59 102,87"],
  email: ["12,42 143,7 103,110 78,76 53,94 49,61 12,42", "49,61 143,7 69,65 53,94", "69,65 78,76"],
  research: ["23,41 48,33 74,19 98,28 110,51 101,75 78,88 52,80 40,57 48,33", "101,75 121,94 134,106"],
  writing: ["20,108 55,75 103,38", "35,94 43,54 71,28 99,18 137,13 121,43 92,52 109,55 82,76 35,94"],
  star: ["15,48 60,43 80,6 100,43 145,48 112,76 120,112 80,94 40,112 48,76 15,48"],
};

function Constellation(props: { focus: OnboardingFocus | undefined }) {
  const lines = () => constellations[props.focus ?? "star"];
  const stars = createMemo(() => Array.from(new Set(lines().flatMap((line) => line.split(" ")))));
  return (
    <svg aria-hidden="true" class="flight-chart" viewBox="0 0 160 120" fill="none">
      <For each={lines()}>
        {(line) => (
          <polyline
            pathLength="1"
            points={line}
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.1"
          />
        )}
      </For>
      <For each={stars()}>
        {(point, i) => (
          <g transform={`translate(${point})`} fill="currentColor">
            <circle r="5" opacity="0.16" />
            <circle r="2" />
            <Show when={i() % 3 === 0}>
              <path class="flight-twinkle" d="M-8 0Q0 0 0-10Q0 0 8 0Q0 0 0 10Q0 0-8 0Z" />
            </Show>
          </g>
        )}
      </For>
    </svg>
  );
}

function CrewBalloons(props: {
  fabric: BalloonFabric;
  crew: readonly FirstRunSpecialist[];
  joined: (seed: string) => boolean;
}) {
  return (
    <div class="flight-crew">
      <For each={props.crew}>
        {(member) => (
          <div
            class="flight-crew-balloon"
            data-joined={props.joined(member.avatarSeed) ? "" : undefined}
            style={{ color: avatarHeadColor(member.avatarSeed, member.avatarHue) }}
          >
            <svg aria-hidden="true" viewBox="0 0 360 460">
              <g stroke="var(--flight-dusk)" stroke-width="5" fill="none">
                <path d="M66 206L128 372M290 206L232 372M140 283L148 372M220 283L212 372" />
              </g>
              <use href={props.fabric.envelope.href} fill="currentColor" />
              <path
                d="M166 24C24 46 99 259 157 313H180C142 214 126 78 166 24M185 24C319 43 269 223 201 313H182C219 162 226 92 185 24Z"
                fill="var(--scene-cream)"
                opacity="0.5"
              />
              <use href={props.fabric.envelope.href} fill={props.fabric.silk.paint} opacity="0.7" />
            </svg>
            <AgentAvatar class="flight-crew-face" seed={member.avatarSeed} hue={member.avatarHue} />
            <svg aria-hidden="true" viewBox="0 0 360 460">
              <path d="M112 384H248L234 452H126Z" fill="var(--flight-dusk)" />
              <path d="M106 384H254" stroke="var(--flight-peach)" stroke-width="12" stroke-linecap="round" />
            </svg>
          </div>
        )}
      </For>
    </div>
  );
}

function Pennant(props: { name: string }) {
  return (
    <div class="flight-pennant">
      <svg aria-hidden="true" viewBox="0 0 140 44" preserveAspectRatio="none" fill="none">
        <path d="M140 4C97 -3 54 10 0 1L14 22L0 41C54 50 97 34 140 40Z" fill="var(--flight-patch)" />
        <path
          d="M136 7C96 1 55 13 7 5M136 37C97 31 54 46 7 38"
          stroke="var(--flight-peach)"
          stroke-width="1.2"
          stroke-dasharray="3 2"
          vector-effect="non-scaling-stroke"
        />
        <path d="M28 44L42 5L68 4L57 43Z" fill="var(--scene-light)" opacity="0.09" />
      </svg>
      <bdi dir="auto">{props.name}</bdi>
    </div>
  );
}

function Airship(props: { fabric: BalloonFabric; name: string; lift: number }) {
  const flare = svgResource();
  const fire = svgResource();
  const rope = svgResource();
  const canopy = svgResource();
  const basket = svgResource();
  return (
    <div class="flight-airship">
      <svg aria-hidden="true" viewBox="0 0 360 460" fill="none">
        <defs>
          <radialGradient id={flare.id}>
            <stop stop-color="var(--scene-light)" />
            <stop offset="0.22" stop-color="var(--flight-peach)" stop-opacity="0.96" />
            <stop offset="0.55" stop-color="var(--openbot-felt-amber-top)" stop-opacity="0.57" />
            <stop offset="1" stop-color="var(--openbot-felt-amber-top)" stop-opacity="0" />
          </radialGradient>
          <radialGradient id={fire.id} cx="52%" cy="89%" r="56%">
            <stop stop-color="var(--scene-cream)" />
            <stop offset="0.4" stop-color="var(--openbot-felt-amber-top)" stop-opacity="0.84" />
            <stop offset="1" stop-color="var(--openbot-felt-raspberry-top)" stop-opacity="0" />
          </radialGradient>
          <linearGradient id={rope.id} x1="0" x2="1" y2="0">
            <stop stop-color="var(--flight-dusk)" />
            <stop offset="1" stop-color="var(--openbot-felt-amber-bottom)" />
          </linearGradient>
          <radialGradient id={canopy.id} cx="73%" cy="28%" r="80%">
            <stop stop-color="var(--scene-cream)" />
            <stop offset="0.32" stop-color="var(--scene-lilac)" />
            <stop offset="0.84" stop-color="var(--flight-violet)" />
            <stop offset="1" stop-color="var(--flight-dusk)" />
          </radialGradient>
          <linearGradient id={props.fabric.silk.id} x1="0" y1="0" x2="0.15" y2="1">
            <stop stop-color="var(--scene-light)" stop-opacity="0.65" />
            <stop offset="0.4" stop-color="var(--scene-lilac)" stop-opacity="0.12" />
            <stop offset="0.7" stop-color="var(--scene-blue)" stop-opacity="0.18" />
            <stop offset="1" stop-color="var(--flight-dusk)" stop-opacity="0.8" />
          </linearGradient>
          <linearGradient id={basket.id}>
            <stop stop-color="var(--flight-pine)" />
            <stop offset="0.24" stop-color="var(--openbot-felt-plum-bottom)" />
            <stop offset="0.7" stop-color="var(--openbot-felt-amber-bottom)" />
            <stop offset="1" stop-color="var(--flight-peach)" />
          </linearGradient>
          <path
            id={props.fabric.envelope.id}
            d="M180 24C82 24 28 44 26 128C23 208 42 233 95 264Q131 282 148 311H212Q227 282 265 264C318 233 337 208 334 128C332 44 278 24 180 24Z"
          />
        </defs>
        <g stroke={rope.paint} stroke-width="2.4">
          <path d="M68 226L151 379M292 226L209 379M111 250L159 380M249 250L201 380M150 306L156 380M210 306L204 380" />
        </g>
        <use href={props.fabric.envelope.href} fill={canopy.paint} />
        <use href={props.fabric.envelope.href} class="flight-lantern" fill={fire.paint} />
        <use href={props.fabric.envelope.href} fill={props.fabric.silk.paint} />
        <g fill="var(--flight-violet)" opacity="0.32">
          <path d="M180 24Q31 20 61 188C72 251 136 259 157 311H148Q132 282 95 264C42 233 23 208 26 128C28 44 82 24 180 24Z" />
          <path d="M152 25C95 61 102 192 127 239L163 311L177 311C148 209 146 86 180 24Z" />
          <path d="M211 25C300 59 261 219 236 248L199 311L187 311C224 180 218 51 193 24Z" />
        </g>
        <g stroke="var(--scene-cream)">
          <path
            opacity="0.63"
            d="M180 24C82 24 28 44 26 128M180 24C268 29 318 37 332 111S311 233 263 263"
            stroke-width="2.5"
          />
          <path
            opacity="0.4"
            d="M178 25C46 28 29 167 95 238C124 269 135 268 159 311M165 25C92 56 105 205 138 250L166 310M196 25C249 66 211 272 194 310M191 24C292 35 289 201 239 251Q216 277 201 310M181 24Q120 28 112 56"
          />
          <path
            opacity="0.85"
            d="M37 196Q68 232 106 209Q140 252 181 222Q222 252 258 209Q296 232 324 196"
            stroke-width="2.3"
          />
        </g>
        <path d="M145 305H215L212 322H148Z" fill={basket.paint} />
        <path d="M146 306H214M149 318H211" stroke="var(--flight-peach)" stroke-width="2" />
        <g class="flight-burner">
          <path d="M179 360C173 342 159 344 180 319C202 348 185 346 179 360Z" fill="var(--openbot-felt-amber-top)" />
          <path d="M180 359Q168 343 180 331Q192 343 180 359Z" fill="var(--scene-cream)" />
        </g>
        <Show keyed when={props.lift}>
          {(_stage) => (
            <g class="flight-lift">
              <use href={props.fabric.envelope.href} fill={fire.paint} opacity="0.8" />
              <ellipse cx="180" cy="331" rx="57" ry="76" fill={flare.paint} />
            </g>
          )}
        </Show>
        <g stroke="var(--flight-dusk)" stroke-width="3">
          <path d="M152 386V365Q152 361 157 361H203Q208 361 208 365V386M170 361V380M190 361V380" />
        </g>
        <Show when={props.name}>
          <path d="M145 389Q136 382 131 385L130 417L150 412" fill="var(--flight-dusk)" />
        </Show>
        <path d="M142 379H218L211 421Q180 431 149 421Z" fill={basket.paint} />
        <path
          d="M149 395Q176 400 211 395M151 404Q176 410 210 404M153 414Q176 419 208 414"
          stroke="var(--flight-peach)"
          stroke-width="2"
          opacity="0.5"
        />
        <path d="M142 380Q180 386 218 380" stroke="var(--flight-dusk)" stroke-width="8" stroke-linecap="round" />
        <path d="M145 378Q184 383 219 378" stroke="var(--flight-peach)" stroke-width="2" stroke-linecap="round" />
      </svg>
      <Show when={props.name}>
        <Pennant name={props.name} />
      </Show>
      <AppLogo class="flight-face" variant="production" animation="blink" />
    </div>
  );
}

export function FirstRunScene(props: FirstRunSceneProps) {
  const fabric = { envelope: svgResource(), silk: svgResource() };
  const position = createMemo(() => route[props.step]);
  const flame = createMemo((previous?: { stage: number; lift: number }) => {
    const { stage } = position();
    return { stage, lift: previous && stage > previous.stage ? stage : 0 };
  });
  const aboard = (seed: string) => props.step === "agents" && props.joined(seed);
  const flagName = () => (position().stage <= route.name.stage ? "" : props.name);
  return (
    <div
      class="scene-balloon"
      data-focus={props.focus}
      style={{
        "--stage": position().stage,
        "--flight-x": `${position().x}%`,
        "--flight-y": `${position().y}%`,
        "--flight-scale": position().scale,
      }}
    >
      <div class="flight-daylight" />
      <div class="flight-sunset" />
      <NightSky />
      <MorningSky />
      <Constellation focus={props.focus} />
      <Orbit />
      <Summits />
      <Valley />
      <CrewBalloons fabric={fabric} crew={props.crew} joined={aboard} />
      <CloudSea />
      <div class="flight-ascent">
        <Airship fabric={fabric} name={flagName()} lift={flame().lift} />
      </div>
      <Grain />
    </div>
  );
}
