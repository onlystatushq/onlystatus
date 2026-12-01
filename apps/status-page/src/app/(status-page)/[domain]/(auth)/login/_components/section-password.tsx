"use client";

import {
  Section,
  SectionDescription,
  SectionHeader,
  SectionTitle,
} from "@/components/content/section";
import { FormPassword } from "@/components/forms/form-password";
import { useTRPC } from "@/lib/trpc/client";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMutation } from "@tanstack/react-query";
import { useParams } from "next/navigation";

export function SectionPassword() {
  const { domain } = useParams<{ domain: string }>();
  const trpc = useTRPC();
  const verifyPasswordMutation = useMutation(
    trpc.statusPage.verifyPassword.mutationOptions({}),
  );

  return (
    <Section className="m-auto w-full max-w-lg rounded-lg border bg-card p-4">
      <SectionHeader>
        <SectionTitle>Protected Page</SectionTitle>
        <SectionDescription>
          Enter the password to access the status page.
        </SectionDescription>
      </SectionHeader>
      <div className="flex flex-col gap-2">
        <FormPassword
          id="password-form"
          onSubmit={async (values) => {
            const result = await verifyPasswordMutation.mutateAsync({
              slug: domain,
              password: values.password,
            });
            if (result) {
              // NOTE: reload on purpose. The response to the mutation set
              // the access cookie (it is not readable from here). With it,
              // the middleware redirects away from the login screen to a
              // validated target, and the page is rendered with access. A
              // client side transition would reuse what the login screen
              // cached without the cookie.
              window.location.reload();
            }
          }}
        />
        <Button type="submit" form="password-form">
          Submit
        </Button>
      </div>
    </Section>
  );
}
