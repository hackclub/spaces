import app from './app.js';
import pg from './lib/db.js';
import { config } from './lib/config.js';
import { startAutoStopJob } from './modules/spaces/auto-stop.service.js';

const port = config.port;

async function main() {
	await pg.migrate.latest({
		directory: "./migrations"
	})

	app.listen(port, () => {
		console.log(`Server is up at port http://localhost:${port}`);
		startAutoStopJob();
	});
}

main()