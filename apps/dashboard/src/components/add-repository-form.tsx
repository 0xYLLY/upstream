import type { SubmitEvent } from "react";

type Props = { onAdd: (path: string) => void };

export function AddRepositoryForm(props: Props) {
	const { onAdd } = props;

	function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
		event.preventDefault();
		const path = new FormData(event.currentTarget).get("path");
		if (typeof path !== "string" || path.trim() === "") return;
		event.currentTarget.reset();
		onAdd(path.trim());
	}

	return (
		<form onSubmit={handleSubmit}>
			<input
				required
				name={"path"}
				aria-label={"Repository directory"}
				placeholder={"Absolute path to a Git repository"}
			/>
			<button type={"submit"}>Add</button>
		</form>
	);
}
