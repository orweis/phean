Phean.ai ("Phean") is an independent project by Or Weis, an individual. It is not a product of Permit Inc., Permit.io Ltd. or any other company. This policy explains how Or Weis, who runs Phean ("we", "us"), collects and uses information through it. Phean is a shared task and goal ledger for people and the AI agents they connect to it. The policy covers the website at phean.ai and the Phean service (the "Service") that we provide to the people and organizations who create workspaces in it ("Customers"), their invited members, and the agents they connect ("Users").

By creating an account or using the Service, you acknowledge that we process your information as this policy describes.

## Information we process

**Account information.** You create an account with your name, email address and a password, which we store only as a salted hash. If you sign in with GitHub or Google instead, we receive your name, email address, profile picture and whether the provider has verified your email. We never receive your password for those services. We call this "Account Information".

**Workspace content.** Everything people and agents put into a workspace: tasks, goals, notes and memory, documents and files, the questions agents ask and the answers people give, links to agent sessions, and the activity log of who changed what. We process workspace content on behalf of the Customer who owns the workspace, to provide the Service to them. We call this "Workspace Content".

**Member and invitation information.** The names, email addresses and roles of the people in a workspace, and the email addresses of people invited to join one.

**Agent and integration information.** The name and level of each agent connected to a workspace, the person who approved it, its OAuth client details, and hashed access keys. For webhooks, we keep the URL you register and a log of recent deliveries.

**Scheduling information.** If you ask for a time on someone's scheduling page, we keep the name, email address and note you give, and the time, so that the page's host and the AI agent that runs their calendar can answer you. If you write to say when you are free and are not signed in, we email you a code to check that the address is yours. We delete it 90 days after the request is finished. Your IP address is used for a short time to limit repeated requests.

**Session and security information.** When you sign in, we record your IP address, your browser's user agent and the times you signed in, to keep sessions secure, to limit repeated sign-in attempts, and to investigate abuse.

**Usage information.** If you allow analytics, we use Google Analytics 4 to learn how the website and the Service are used. It receives the pages you visit: on the public website their address, and in the Service only the kind of page (such as "a task page"), without workspace names or ids; which features you use (such as answering a decision, or switching the board to the calendar); your device type, browser, screen size and approximate location, as Google Analytics collects them; the domain of a link you follow out of the Service (such as "slack.com", never the full address); and, if you are signed in, an id made by hashing your Phean account id with a secret only Phean holds, which stands for you without naming you. It never receives your name, your email address, the titles of tasks, goals or documents, or anything that people or agents write in Phean. We call this "Usage Information".

**Workspace activity.** Separately from your choice in the bar, Phean's server tells Google Analytics, in aggregate, what happens in workspaces where no browser is involved, such as an agent connecting, asking a decision, capturing tasks or running a pipeline, and an account or workspace being created. These records carry the kind of action and counts in broad ranges, a hashed id for the workspace, and never any person's id, name, email address or anything written in Phean. We use them, on the basis of our legitimate interest in understanding how the Service is used, to improve it.

**Privacy requests.** If you ask to use one of your rights, we keep the request, what we did about it, and the information we needed to confirm your identity, for as long as we must to show that we handled it.

**Inquiries.** If you write to us, we keep your name, email address, the content of your message and anything else you choose to send.

Giving us this information is not a legal requirement, but without Account Information we cannot create your account or provide the Service.

## How we use information

We use information to:

- create and secure your account, and sign you in;
- provide the Service to Customers, including showing workspace content to the people and agents a Customer has let in, and delivering the webhooks a Customer has set up;
- respond to your questions and requests;
- understand, if you allow analytics, which pages and features are used, so we can improve them;
- maintain and improve the Service, assure its quality, troubleshoot problems, prevent fraud and abuse, resolve disputes, and enforce our terms;
- comply with the law.

We do not sell personal information, and we do not use Workspace Content to train AI models. We send you marketing only with your prior consent.

## Who we share information with

We do not share personal information with third parties except:

- **Service providers** that process it for us under contract, only to run the Service. Today these are Vercel, which hosts the Service and stores uploaded files, Neon, which hosts our database, and, if you allow analytics, Google, which processes Usage Information for us through Google Analytics (see [Google's privacy policy](https://policies.google.com/privacy)).
- **Sign-in providers.** If you choose to sign in with GitHub or Google, that provider learns that you signed in to Phean.
- **Agents and integrations that a workspace connects.** An agent approved for a workspace, and a webhook its Customer registers, receive the workspace content that the Customer's settings allow. The Customer decides which agents and webhooks to connect.
- **Authorities and advisers**, where the law requires it, or where someone abuses the Service or breaks the law and we need legal counsel or the help of the authorities.
- **A successor**, if Phean is transferred to another person or to a company (including one that Or Weis forms to run it). We will tell account holders before their information becomes subject to a different privacy policy.

## Cookies

Phean uses cookies that it needs to work:

- a session cookie that keeps you signed in;
- a preference cookie (`phean-appearance`) that remembers whether you chose light, dark or system appearance;
- preference cookies that remember how you laid out views such as the board;
- a preference cookie (`phean-consent`) that remembers whether you allowed analytics, for a year;
- if you verified your email address on a scheduling page, a cookie (`phean-visitor`) that remembers the address on those pages for 7 days;
- after you delete a workspace, a cookie (`phean-deleted-workspace`) that carries its name to your list of workspaces to say it was deleted, for at most a minute.

With your consent, Phean also uses Google Analytics cookies: `_ga`, which holds a random id for your browser, and `_ga_<id>`, which keeps the state of your visit. Google Analytics loads only after you accept it in the bar that asks when you first visit; until then no Google script runs and nothing is sent to Google. We use it for analytics alone: no advertising, no ad personalization, and Google signals are off. You can change your mind at any time with "Analytics choice" in the site's footer or the Analytics card on your account page. Declining, there or in the bar, stops analytics and deletes the Google Analytics cookies. After you sign up, sign in, create or delete a workspace or accept an invitation, a short-lived cookie (`phean-ga-signal`, ten minutes) tells the next page which of those happened, so it can be counted; it holds only the kind of event, and is set only if you allowed analytics.

We do not use advertising cookies. You can delete or block cookies in your browser's settings, but you will then have to sign in again, and Phean will not be able to keep you signed in.

## Security and retention

We protect information with encryption in transit, hashed passwords and keys, access checks on every workspace, and limits on repeated sign-in attempts. No system is perfectly secure, so we cannot promise that information will never be accessed without permission.

We keep Account Information while your account exists. We keep Workspace Content until the Customer, or a person or agent with permission, deletes it, or until the workspace is deleted. Webhook delivery logs are kept for 7 days.

A workspace's owner can delete it from its Settings page. Deleting a workspace deletes all of its Workspace Content at once: its tasks, goals, decisions, documents, memories, activity, agents and their access, pipelines, webhooks and their delivery logs, notification settings, invitations and memberships, and the usage counts we keep about it. Document files held with our file storage provider are deleted within minutes after that, and retried until they are gone. People who were members keep their accounts and their other workspaces. We keep a record that the workspace was deleted, with its name and address, who deleted it, when, and how many items of each kind it held, but none of their content. Copies in our database provider's backups expire on that provider's backup schedule, after which nothing of the workspace's content remains. Google Analytics keeps Usage Information for 14 months. We may keep information longer where we must, to meet legal obligations, resolve disputes, or enforce our agreements.

## International transfers

We store and process information in the United States, and our service providers may process it in other countries, which may not offer the same protection as the place you live. Where the GDPR or UK GDPR applies, we transfer information out of the European Economic Area or the United Kingdom only with an appropriate safeguard: an adequacy decision, or the European Commission's Standard Contractual Clauses (and the UK Addendum) in our agreements with service providers, or the EU-U.S. Data Privacy Framework where a provider is certified under it. You can ask us for a copy of the safeguard that applies.

## Who is responsible for your information

Phean is run by Or Weis, an individual, who is the controller of your Account Information, Usage Information, session and security information, and inquiries, under the EU and UK General Data Protection Regulation (GDPR) and similar laws. Under the California Consumer Privacy Act (CCPA), Or Weis is the "business" for that information. You can reach the controller at or@bitweis.com.

For Workspace Content, and for member and invitation information inside a workspace, the Customer who owns the workspace is the controller (or "business"), and we process it only on their behalf and on their instructions, as their processor (or "service provider"). Please send requests about that information to the Customer first. We will help them answer it, and if you write to us we will pass your request on to them.

## Legal bases (GDPR)

Where the GDPR or UK GDPR applies, we rely on these legal bases:

- **Performing our contract with you**, to create and run your account, sign you in, and provide the Service.
- **Our legitimate interests**, to keep the Service secure, prevent fraud and abuse, understand in aggregate how workspaces are used and improve the Service, answer inquiries, and handle a transfer of Phean. We have weighed these interests against your rights, and you can object to them at any time.
- **Your consent**, for Google Analytics and for marketing. You can withdraw consent at any time, without affecting what we did before you withdrew it.
- **Complying with the law**, where a law requires us to keep or disclose information.

## Your rights under the GDPR

If you are in the European Economic Area, the United Kingdom, Switzerland, or a place with similar laws, you have the right to:

- **access** the personal information we hold about you and get a copy of it;
- **correct** information that is wrong or incomplete;
- **erase** your information ("the right to be forgotten"), including by deleting your account;
- **restrict** how we process it while a question about it is settled;
- **receive it in a portable format** (data portability), and have it sent to another service where that is technically feasible;
- **object** to processing based on our legitimate interests, and to direct marketing at any time;
- **withdraw consent** you have given, such as to analytics, at any time;
- not be subject to a decision based solely on automated processing that has legal or similarly significant effects on you. We make no such decisions.

You also have the right to complain to the data protection authority where you live or work, or where you believe your rights were infringed. We would appreciate the chance to address your concern first.

## Your rights under the CCPA

If you are a California resident, the CCPA gives you rights over your personal information. We honor these rights for everyone who asks, whether or not the CCPA applies to a project of Phean's size.

In the last 12 months we have collected these categories of personal information, from you, from the sign-in provider you chose, and from the Service as you use it: identifiers (name, email address, account ids, IP address); customer records (account details); internet or other electronic network activity (sign-in records and, if you allow it, Usage Information); approximate geolocation derived from your IP address; professional information you put into a workspace; and account login credentials, a category of sensitive personal information, which we keep only as a salted hash. We collect and use them for the purposes in "How we use information", disclose them for a business purpose only to the service providers listed in "Who we share information with", and keep them for the periods in "Security and retention".

**We do not sell your personal information, and we do not share it for cross-context behavioral advertising.** We have not done either in the last 12 months, and we do not knowingly sell or share the personal information of anyone under 16. We use sensitive personal information only to provide the Service and keep it secure, so there is nothing to ask us to limit.

You have the right to:

- **know** what personal information we collect, use and disclose about you, and to access a copy of it;
- **delete** personal information we collected from you;
- **correct** inaccurate personal information;
- **opt out** of the sale or sharing of personal information. We do neither, so you need take no action;
- **limit** the use of sensitive personal information. We use it only as the CCPA allows without that right applying;
- **not be discriminated against** for using any of these rights. We will not deny you the Service, charge you differently, or give you a lower quality of service because you used them.

You can use these rights yourself or through an authorized agent. We will ask an agent for proof that you authorized them, and may ask you to confirm your identity directly.

## How to make a request

To use any of the rights above, or to ask us to delete your account, write to or@bitweis.com from the email address on your account, and say which right you want to use. If you write from another address, we may ask you to confirm your identity first, by asking for details only the account holder would know. We will not ask for more information than we need to confirm who you are, and we use it only for that.

We will answer within one month under the GDPR, or 45 days under the CCPA. Where a request is complex or there are many, we may extend that once, by up to two more months under the GDPR or 45 more days under the CCPA, and we will tell you why. Requests are free, unless they are clearly unfounded or excessive. If we cannot do what you ask, we will tell you why, and you may appeal by replying to our answer.

You can also do much yourself: change your analytics choice on your account page or with "Analytics choice" in the footer, and delete a workspace you own from its Settings page.

## Children

Phean is a tool for work and is not directed at children under 16. We do not knowingly collect information from them. If you believe a child has given us information, write to us and we will delete it.

## Changes to this policy

If we change this policy, we will update the date below and, for material changes, tell account holders by email or in the Service. The current version is always at phean.ai/privacy.

## Contact

Phean.ai, a project by Or Weis
or@bitweis.com

Last updated December 17, 2026.
