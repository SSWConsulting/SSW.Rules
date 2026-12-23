import { CodeXml, Info, TriangleAlert } from "lucide-react";
import React from "react";
import ReactCountryFlag from "react-country-flag";
import { FaLightbulb } from "react-icons/fa6";
import { Template } from "tinacms";
import { TinaMarkdown } from "tinacms/dist/rich-text";
import { withTinaImageSrc } from "@/lib/tinaAssets";
import { withBasePath } from "@/lib/withBasePath";
import { toolbarFields } from "@/tina/collection/shared/toolbarFields";
import MarkdownComponentMapping from "../tina-markdown/markdown-component-mapping";
import { Figure, inlineFigureDefaultItem, inlineFigureFields } from "./figure";
import { imageEmbedTemplate } from "./imageEmbed";
import { youtubeEmbedTemplate } from "./youtubeEmbed";

// Inline code inside greybox needs a white background to contrast with the gray container
const GreyboxInlineCode = (props: any) => <code className="bg-white py-1 px-2 rounded-sm" {...props} />;

// Built on first render, never at module load: markdown-component-mapping imports this module
// through embeds/index, so MarkdownComponentMapping is still uninitialized while this module
// evaluates, and reading it here fails the production build ("Cannot access ... before initialization").
let greyboxMarkdownComponents: typeof MarkdownComponentMapping | undefined;
const getGreyboxMarkdownComponents = () => {
  greyboxMarkdownComponents ??= { ...MarkdownComponentMapping, code: GreyboxInlineCode };
  return greyboxMarkdownComponents;
};

function YakShaverIcon() {
  return (
    <div className="w-8 h-8 mr-4 flex items-start justify-center">
      <img src={withBasePath("/icons/yakshaver.svg")} alt="Yak Shave" className="w-8 h-8" />
    </div>
  );
}

type BoxVariant = "greybox" | "info" | "todo" | "china" | "codeauditor" | "highlight" | "warning" | "tips" | "yakshaver";

type VariantConfig = {
  containerClass: string;
  icon?: JSX.Element;
  textClass?: string;
};

const variantConfig: Record<BoxVariant, VariantConfig> = {
  greybox: {
    containerClass: "bg-gray-100",
  },
  info: {
    containerClass: "bg-white border",
    icon: (
      <div className="w-8 h-8 mr-4 flex items-start justify-center text-ssw-red">
        <Info className="w-8 h-8" />
      </div>
    ),
  },
  todo: {
    containerClass: "bg-white border border-red-500 text-[var(--ssw-red)] font-semibold",
    textClass: "text-[var(--ssw-red)]",
  },
  china: {
    containerClass: "bg-white border",
    icon: (
      <div className="w-8 h-8 mr-4 flex items-start justify-center">
        <ReactCountryFlag countryCode="CN" svg className="w-8! h-8!" />
      </div>
    ),
  },
  yakshaver: {
    containerClass: "bg-white border",
    icon: <YakShaverIcon />,
  },
  codeauditor: {
    containerClass: "bg-white border",
    icon: (
      <div className="w-8 h-8 mr-4 flex items-start justify-center text-ssw-red">
        <CodeXml className="w-8 h-8" />
      </div>
    ),
  },
  highlight: {
    containerClass: "bg-yellow-200 text-yellow-900",
  },
  warning: {
    containerClass: "bg-white border",
    icon: (
      <div className="w-8 h-8 mr-4 flex items-start justify-center text-ssw-red">
        <TriangleAlert className="w-8 h-8" />
      </div>
    ),
  },
  tips: {
    containerClass: "bg-white border",
    icon: (
      <div className="w-8 h-8 mr-4 flex items-start justify-center text-ssw-red">
        <FaLightbulb className="w-8 h-8" />
      </div>
    ),
  },
};

export function BoxEmbed(props: any) {
  // Handle both cases: props.data (from BoxEmbedComponent) or props directly (from IntroEmbed)
  const data = props.data || props;

  // Safety check: if data is undefined or null, return null
  if (!data) {
    return null;
  }

  // Support both legacy 'variant' and new 'style' prop names
  const variant: BoxVariant = (data?.style || "greybox") as BoxVariant;
  const config = variantConfig[variant];
  const figure: string = data?.figure || "";
  const figurePrefix: any = data?.figurePrefix || "none";

  // The <figure> carries the outer margin so the caption can sit tight under the box.
  // While the box held my-4 itself, its margin-bottom collapsed with the caption's
  // margin-top, leaving a full paragraph-gap between a box and its own caption (#2897).
  return (
    <figure className="my-4">
      <div className={`p-4 rounded-sm ${config.containerClass}`}>
        <div className="flex items-start">
          {config.icon}
          <div
            className="
              min-w-0 w-0 flex-1 break-words whitespace-normal
              [&_pre]:max-w-full
              [&_pre]:overflow-x-auto
              [&_pre]:whitespace-pre
              [&_img]:max-w-full [&_img]:h-auto
              [&_p:last-child]:mb-0
              [&_.code-block:last-child]:mb-0"
          >
            <TinaMarkdown
              content={withTinaImageSrc(data.body)}
              components={variant === "greybox" ? getGreyboxMarkdownComponents() : MarkdownComponentMapping}
            />
          </div>
        </div>
      </div>
      <Figure as="figcaption" prefix={figurePrefix} text={figure} />
    </figure>
  );
}

export const boxEmbedTemplate: Template = {
  name: "boxEmbed",
  label: "Box",
  ui: {
    defaultItem: {
      body: {
        type: "root",
        children: [
          {
            type: "p",
            children: [{ text: "This is a box." }],
          },
        ],
      },
      ...inlineFigureDefaultItem,
    },
  },
  fields: [
    {
      name: "style",
      label: "Style",
      type: "string",
      options: [
        { value: "greybox", label: "Default (Greybox)" },
        { value: "info", label: "Info" },
        { value: "warning", label: "Warning" },
        { value: "tips", label: "Tips" },
        { value: "highlight", label: "Highlight" },
        { value: "china", label: "China" },
        { value: "codeauditor", label: "CodeAuditor" },
        { value: "yakshaver", label: "YakShaver" },
        { value: "todo", label: "Todo" },
      ],
    },
    {
      name: "body",
      label: "Body",
      type: "rich-text",
      toolbarOverride: toolbarFields,
      templates: [youtubeEmbedTemplate, imageEmbedTemplate],
    },
    ...(inlineFigureFields as any),
  ],
};

export const boxEmbedComponent = {
  boxEmbed: (props: any) => <BoxEmbed data={props} />,
};
