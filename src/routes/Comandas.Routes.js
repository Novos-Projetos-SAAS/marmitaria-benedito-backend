import { Router } from 'express';
import { verifyToken } from '../middlewares/verifyToken.js';
import { checkPermission } from '../middlewares/checkPermission.js';
import {
  listarComandas, detalharComanda, abrirComanda,
  lancarProduto, lancarAvulso, removerItem, fecharComanda
} from '../controllers/Comandas.Controller.js';

const router = Router();
router.use(verifyToken);

router.get('/', checkPermission('comandas.listar'), listarComandas);
router.get('/:id', checkPermission('comandas.listar'), detalharComanda);
router.post('/', checkPermission('comandas.criar'), abrirComanda);
router.post('/:id/itens/produto', checkPermission('comandas.lancar'), lancarProduto);
router.post('/:id/itens/avulso', checkPermission('comandas.lancar_manual'), lancarAvulso);
router.delete('/:id/itens/:itemId', checkPermission('comandas.remover_item'), removerItem);
router.post('/:id/fechar', checkPermission('comandas.fechar'), fecharComanda);

export default router;
