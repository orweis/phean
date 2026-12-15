import type { Metadata } from "next";

import { AuthPage, authMetadata } from "../auth-page";

export function generateMetadata({ searchParams }: PageProps<"/sign-up">): Promise<Metadata> {
  return authMetadata("sign-up", searchParams);
}

export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return <AuthPage mode="sign-up" searchParams={searchParams} />;
}
