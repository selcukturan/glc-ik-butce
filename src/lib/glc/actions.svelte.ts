import type { Toaster } from '#lib/components/ui/toast/index.js';
import { errorText } from './format.js';

/** Düğme işi: sürerken busy olur, hata bildirimle gösterilir. Başarılıysa true döner. */
export class Work {
	busy = $state(false);
	readonly #toaster: Toaster;
	constructor(toaster: Toaster) {
		this.#toaster = toaster;
	}
	readonly run = async (job: () => Promise<unknown>, success?: string): Promise<boolean> => {
		if (this.busy) return false;
		this.busy = true;
		try {
			await job();
			if (success) this.#toaster.success(success);
			return true;
		} catch (err) {
			this.#toaster.error(err, errorText(err));
			return false;
		} finally {
			this.busy = false;
		}
	};
}
