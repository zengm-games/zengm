import { useState } from "react";
import { WEBSITE_ROOT } from "../../common/constants.ts";
import { showNotification } from "./showNotification.ts";

type Status = "init" | "waiting" | "success" | "fail";

const PersistentStorageNotification = ({
	initialStatus,
}: {
	initialStatus: Status;
}) => {
	const [status, setStatus] = useState(initialStatus);

	let contents;
	if (status === "success") {
		contents = (
			<>
				<b className="text-success">Success!</b> You can always view your
				persistent storage settings by going to Tools &gt; Global Settings.
			</>
		);
	} else if (status === "fail") {
		contents = (
			<>
				<b className="text-danger">Failed to enable persistent storage!</b> You
				can always view your persistent storage settings by going to Tools &gt;
				Global Settings.
			</>
		);
	} else {
		contents = (
			<>
				<div>
					Game data is stored in your browser profile, so{" "}
					<a
						href={`https://${WEBSITE_ROOT}/manual/faq/#missing-leagues`}
						target="_blank"
					>
						your browser may delete it if disk space is low
					</a>
					. Enabling persistent storage helps protect against this.
				</div>
				<button
					className="btn btn-primary mt-2"
					disabled={status === "waiting"}
					onClick={async () => {
						setStatus("waiting");
						const result = await navigator.storage.persist();
						if (result) {
							setStatus("success");
						} else {
							setStatus("fail");
						}
					}}
				>
					Enable persistent storage
				</button>
			</>
		);
	}

	return (
		<>
			<b>Persistent Storage</b>
			<div className="mt-2">{contents}</div>
		</>
	);
};

// Safari supports navigator.storage.persist but not the "persistent-storage" permission, in which case query throws an error
const getPermissionState = async () => {
	try {
		const permission = await navigator.permissions.query({
			name: "persistent-storage",
		});
		return permission.state;
	} catch {
		return "unsupported";
	}
};

// Always tries to enable persistent storage if that's possible without prompting the user. If that doesn't work, `notify` controls whether to bother the user about it.
export const requestPersistentStorage = async ({
	notify,
}: {
	notify: boolean;
}) => {
	if (!navigator.storage?.persist || !navigator.storage.persisted) {
		return;
	}

	if (await navigator.storage.persisted()) {
		return;
	}

	const permissionState = await getPermissionState();

	// If possible to get persistent storage without prompting the user, do it! Safari never prompts, it just decides on its own.
	const canRequestSilently =
		permissionState === "granted" || permissionState === "unsupported";
	if (canRequestSilently && (await navigator.storage.persist())) {
		return;
	}

	if (!notify) {
		return;
	}

	showNotification({
		extraClass: "",
		type: "info",
		text: (
			<PersistentStorageNotification
				initialStatus={canRequestSilently ? "fail" : "init"}
			/>
		),
		persistent: true,
	});
};
