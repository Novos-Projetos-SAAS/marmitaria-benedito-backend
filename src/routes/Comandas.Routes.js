import { Router } from 'express';
import { verifyToken } from '../middlewares/verifyToken.js';
import { checkPermission } from '../middlewares/checkPermission.js';
import {
  listarComandas, detalharComanda, abrirComanda, listarMesas, criarMesa,
  lancarProduto, lancarAvulso, removerItem, fecharComanda
} from '../controllers/Comandas.Controller.js';
import {
  consultarPrecoKg, configurarPrecoKg, lancarPeso,
  editarMesa, desativarMesa, cancelarComanda
} from '../controllers/OperacaoComandas.Controller.js';

const router = Router();
router.use(verifyToken);

router.get('/', checkPermission('comandas.listar'), listarComandas);
router.get('/mesas', checkPermission('comandas.listar'), listarMesas);
router.post('/mesas', checkPermission('mesas.criar'), criarMesa);
router.put('/mesas/:id', checkPermission('mesas.editar'), editarMesa);
router.post('/mesas/:id/desativar', checkPermission('mesas.desativar'), desativarMesa);
router.get('/configuracoes/preco-kg', checkPermission('comandas.listar'), consultarPrecoKg);
router.put('/configuracoes/preco-kg', checkPermission('comandas.configurar_preco_kg'), configurarPrecoKg);
router.get('/:id', checkPermission('comandas.listar'), detalharComanda);
router.post('/', checkPermission('comandas.criar'), abrirComanda);
router.post('/:id/itens/produto', checkPermission('comandas.lancar'), lancarProduto);
router.post('/:id/itens/avulso', checkPermission('comandas.lancar_manual'), lancarAvulso);
router.post('/:id/itens/peso', checkPermission('comandas.lancar_manual'), lancarPeso);
router.delete('/:id/itens/:itemId', checkPermission('comandas.remover_item'), removerItem);
router.post('/:id/fechar', checkPermission('comandas.fechar'), fecharComanda);
router.post('/:id/cancelar', checkPermission('comandas.cancelar'), cancelarComanda);

export default router;
