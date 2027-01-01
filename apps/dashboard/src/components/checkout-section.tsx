import type { PropsWithChildren } from "react";

import type { Checkout, Repository } from "@upstreamhq/contracts";

type Props = {
	repository: Repository;
	checkout: Checkout;
};

export function CheckoutSection(props: PropsWithChildren<Props>) {
	const { repository, checkout, children } = props;

	return (
		<section>
			<header>
				<h3>
					{repository.name}
					<span className={"muted"}> / {checkout.branch ?? "detached"}</span>
					{!checkout.isMain && <span className={"badge"}>worktree</span>}
				</h3>
				<span className={"path"}>{checkout.path}</span>
			</header>
			{checkout.problem !== null && <p className={"problem"}>{checkout.problem}</p>}
			<ul>{children}</ul>
		</section>
	);
}
