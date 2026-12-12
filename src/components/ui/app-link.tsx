import NextLink from "next/link";
import type { ComponentProps } from "react";
import { LinkPending } from "./link-pending";

/**
 * Odkaz bez automatického přednačítání.
 *
 * Next.js jinak přednačítá každý odkaz, který se objeví na displeji, a po
 * každé akci (odškrtnutí série, uložení) to celé opakuje — jeden klik tak
 * vyvolal až 14 požadavků. Na telefonu ve fitku se slabým signálem se
 * appka pak sekala a zamrzala. Všechny stránky jsou dynamické, takže
 * přednačtení stejně nešetřilo skoro nic.
 */
export default function Link({ prefetch = false, children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={prefetch} {...props}>
      {children}
      <LinkPending />
    </NextLink>
  );
}
