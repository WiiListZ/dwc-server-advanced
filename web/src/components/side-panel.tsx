import { createContext, useContext, useRef, useState, type ComponentProps } from "react"

import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"

const Phone = createContext(false)

/** Details beside the page: a sheet from the right, or a drawer from the bottom on phones. The page stays where it was. */
export function SidePanel({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const isMobile = useIsMobile()
  const onOpenChange = (next: boolean) => !next && onClose()
  // What was open stays visible while the panel slides away.
  const [last, setLast] = useState(children)
  if (open && last !== children) setLast(children)
  const content = open ? children : last
  // Closing gives the focus back to where it was, such as the row that opened the panel.
  const opener = useRef<Element | null>(null)
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus()
  }
  // The panel itself takes the focus: a focused first button would open its tooltip.
  const focus: ComponentProps<typeof SheetContent>["onOpenAutoFocus"] = (event) => {
    event.preventDefault()
    opener.current = document.activeElement
    ;(event.currentTarget as HTMLElement).focus()
  }
  if (isMobile) {
    return (
      <Phone.Provider value>
        <Drawer open={open} onOpenChange={onOpenChange}>
          <DrawerContent className="data-[vaul-drawer-direction=bottom]:max-h-[90svh]" onOpenAutoFocus={focus} onCloseAutoFocus={restoreFocus}>
            {content}
          </DrawerContent>
        </Drawer>
      </Phone.Provider>
    )
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-xl" onOpenAutoFocus={focus} onCloseAutoFocus={restoreFocus}>
        {content}
      </SheetContent>
    </Sheet>
  )
}

export function SidePanelHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("grid shrink-0 gap-4 px-6 pt-6 pb-5 max-md:px-4 max-md:pt-4", className)} {...props} />
}

export function SidePanelTitle({ className, ...props }: ComponentProps<typeof SheetTitle>) {
  const Title = useContext(Phone) ? DrawerTitle : SheetTitle
  return <Title className={cn("text-xl font-semibold tracking-tight", className)} {...props} />
}

export function SidePanelDescription(props: ComponentProps<typeof SheetDescription>) {
  const Description = useContext(Phone) ? DrawerDescription : SheetDescription
  return <Description {...props} />
}

export function SidePanelBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6 max-md:px-4", className)} {...props} />
}

export function SidePanelFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex shrink-0 flex-wrap gap-2 border-t px-6 py-4 *:flex-1 empty:hidden max-md:px-4", className)} {...props} />
}
