import type { Metadata } from "next";

import { AuthPage, authMetadata } from "../auth-page";

export function generateMetadata({ searchParams }: PageProps<"/sign-in">): Promise<Metadata> {
  return authMetadata("sign-in", searchParams);
}

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return <AuthPage mode="sign-in" searchParams={searchParams} />;
}
