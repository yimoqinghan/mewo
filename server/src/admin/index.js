import adminAuthRoutes from './routes/auth.js';
import adminDashboardRoutes from './routes/dashboard.js';
import adminUserRoutes from './routes/users.js';
import adminContentRoutes from './routes/content.js';
import adminAiMeteringRoutes from './routes/ai-metering.js';
import adminProductRoutes from './routes/products.js';
import adminWelfareRoutes from './routes/welfare.js';
import adminSystemRoutes from './routes/system.js';

export default async function adminPlugin(app) {
  await app.register(adminAuthRoutes, { prefix: '/auth' });
  await app.register(adminDashboardRoutes, { prefix: '/dashboard' });
  await app.register(adminUserRoutes, { prefix: '/users' });
  await app.register(adminContentRoutes, { prefix: '/content' });
  await app.register(adminAiMeteringRoutes, { prefix: '/ai' });
  await app.register(adminProductRoutes, { prefix: '/products' });
  await app.register(adminWelfareRoutes, { prefix: '/welfare' });
  await app.register(adminSystemRoutes, { prefix: '/system' });
}
