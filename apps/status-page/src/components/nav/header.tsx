"use client";

import { Link } from "@/components/common/link";
import { usePathnamePrefix } from "@/hooks/use-pathname-prefix";
import { useTRPC } from "@/lib/trpc/client";
import type { StatusPageRouterOutputs as RouterOutputs } from "@openstatus/api/src/status-page";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@openstatus/ui/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Menu, MessageCircleMore } from "lucide-react";
import NextLink from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useState } from "react";

type Page = RouterOutputs["statusPage"]["get"];

function useNav({ showMonitors = true }: { showMonitors?: boolean } = {}) {
  const pathname = usePathname();
  const prefix = usePathnamePrefix();

  const items = [
    {
      label: "Status",
      href: `/${prefix}`,
      isActive: pathname === `/${prefix}`,
    },
    {
      label: "Events",
      href: `${prefix ? `/${prefix}` : ""}/events`,
      isActive: pathname.startsWith(`${prefix ? `/${prefix}` : ""}/events`),
    },
  ];

  if (showMonitors) {
    items.push({
      label: "Monitors",
      href: `${prefix ? `/${prefix}` : ""}/monitors`,
      isActive: pathname.startsWith(`${prefix ? `/${prefix}` : ""}/monitors`),
    });
  }

  return items;
}

export function Header(props: React.ComponentProps<"header">) {
  const trpc = useTRPC();
  const { domain } = useParams<{ domain: string }>();
  const { data: page } = useQuery({
    ...trpc.statusPage.get.queryOptions({ slug: domain }),
  });

  const hasPublicMonitors = page?.monitors?.some((m) => m.public) ?? false;

  return (
    <header {...props}>
      <nav className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-3 py-2">
        <div className="flex shrink-0">
          <div className="flex items-center justify-center">
            <Link
              href={page?.homepageUrl || "/"}
              target={page?.homepageUrl ? "_blank" : undefined}
              rel={page?.homepageUrl ? "noreferrer" : undefined}
            >
              {page?.icon && page.icon.length > 0 ? (
                <img
                  src={page.icon}
                  alt={`${page.title} status page`}
                  className="h-8 w-auto object-contain"
                />
              ) : (
                <Button
                  variant="outline"
                  size="icon"
                  className="size-8 overflow-hidden"
                  asChild
                >
                  <span>
                    <span className="flex size-8 items-center justify-center font-mono">
                      {page?.title
                        ?.split(" ")
                        .map((word) => word.charAt(0))
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </span>
                  </span>
                </Button>
              )}
            </Link>
          </div>
        </div>
        <NavDesktop
          showMonitors={hasPublicMonitors}
          className="hidden md:flex"
        />
        <div className="flex items-center justify-end gap-2">
          {page?.contactUrl ? (
            <GetInTouch buttonType="icon" link={page.contactUrl} />
          ) : null}
          <NavMobile showMonitors={hasPublicMonitors} className="md:hidden" />
        </div>
      </nav>
    </header>
  );
}

function NavDesktop({
  showMonitors,
  className,
  ...props
}: React.ComponentProps<"ul"> & { showMonitors: boolean }) {
  const nav = useNav({ showMonitors });
  return (
    <ul className={cn("flex flex-row gap-0.5", className)} {...props}>
      {nav.map((item) => {
        return (
          <li key={item.label}>
            <Button
              variant={item.isActive ? "secondary" : "ghost"}
              className={cn(
                "border",
                item.isActive ? "border-input" : "border-transparent",
              )}
              size="sm"
              asChild
            >
              <NextLink href={item.href}>{item.label}</NextLink>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function NavMobile({
  showMonitors,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { showMonitors: boolean }) {
  const [open, setOpen] = useState(false);
  const nav = useNav({ showMonitors });
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className={cn("size-8 border", className)}
          {...props}
        >
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="top">
        <SheetHeader className="border-b">
          <SheetTitle>Menu</SheetTitle>
        </SheetHeader>
        <div className="px-1 pb-4">
          <ul className="flex flex-col gap-1">
            {nav.map((item) => {
              return (
                <li key={item.label} className="w-full">
                  <Button
                    variant={item.isActive ? "secondary" : "ghost"}
                    onClick={() => setOpen(false)}
                    className="w-full justify-start"
                    size="sm"
                    asChild
                  >
                    <NextLink href={item.href}>{item.label}</NextLink>
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function GetInTouch({
  buttonType,
  className,
  link,
  ...props
}: React.ComponentProps<typeof Button> & {
  buttonType: "icon" | "text";
  link: string;
}) {
  if (buttonType === "text") {
    return (
      <Button
        variant="outline"
        size="sm"
        type="button"
        className={className}
        asChild
        {...props}
      >
        <a href={link} target="_blank" rel="noreferrer">
          Get in touch
        </a>
      </Button>
    );
  }
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className={cn("size-8", className)}
            asChild
            {...props}
          >
            <a href={link} target="_blank" rel="noreferrer">
              <MessageCircleMore />
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <p>Get in touch</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
