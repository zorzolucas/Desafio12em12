import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makePanel, makeRec } from '../test-fixtures.ts';
import { RatingInput, Stars } from './game.tsx';
import { Board } from './panel/Board.tsx';

function ControlledRating({ initial = null }: { initial?: number | null }) {
  const [value, setValue] = useState<number | null>(initial);
  return <RatingInput label="Nota" value={value} onChange={setValue} />;
}

describe('RatingInput', () => {
  it('anda de meia em meia estrela pelo teclado e limpa com Delete', async () => {
    const user = userEvent.setup();
    render(<ControlledRating initial={6} />);
    const slider = screen.getByRole('slider', { name: 'Nota' });
    expect(slider).toHaveAttribute('aria-valuetext', '3 de 5 estrelas');

    slider.focus();
    await user.keyboard('{ArrowRight}');
    expect(slider).toHaveAttribute('aria-valuetext', '3,5 de 5 estrelas');
    await user.keyboard('{End}');
    expect(slider).toHaveAttribute('aria-valuenow', '5');
    await user.keyboard('{ArrowRight}');
    expect(slider).toHaveAttribute('aria-valuenow', '5');
    await user.keyboard('{Home}');
    expect(slider).toHaveAttribute('aria-valuetext', '0 de 5 estrelas');
    await user.keyboard('{Delete}');
    expect(slider).toHaveAttribute('aria-valuetext', 'Sem nota');
  });

  it('clique na metade esquerda da estrela dá meia estrela', async () => {
    const user = userEvent.setup();
    render(<ControlledRating />);
    await user.click(screen.getByRole('button', { name: '1,5 de 5 estrelas' }));
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '1,5 de 5 estrelas');
  });

  it('desabilitado não reage', async () => {
    const onChange = vi.fn();
    render(<RatingInput label="Nota" value={null} onChange={onChange} disabled />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('Stars anuncia a nota', () => {
    render(<Stars rating={9} />);
    expect(screen.getByRole('img', { name: '4,5 de 5 estrelas' })).toBeInTheDocument();
  });
});

describe('Board', () => {
  const recs = [
    makeRec({ game: { id: 'g1', source: 'igdb', title: 'Outer Wilds', igdbId: 1, steamAppId: null, releaseYear: 2019 }, status: 'completed', rating: 10, commentCount: 2 }),
    makeRec({ authorId: null, game: { id: 'g2', source: 'manual', title: 'Cave Story+', igdbId: null, steamAppId: null, releaseYear: null } }),
  ];

  it('desenha 12 vagas com a faixa no meio', () => {
    render(<Board panel={makePanel({ recommendations: recs })} canRecommend onSelect={() => {}} onRecommend={() => {}} />);
    const grid = screen.getByRole('region', { name: 'Jogos do painel' });
    const children = [...grid.children];
    expect(children).toHaveLength(13);
    expect(within(children[6] as HTMLElement).getByRole('heading', { name: 'Desafio 2027' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Recomendar' })).toHaveLength(10);
    expect(screen.getByText('Painel de @dono, 2 de 12 jogos, coletando')).toBeInTheDocument();
  });

  it('mostra autor removido e o card gerado para jogo sem capa', () => {
    render(<Board panel={makePanel({ recommendations: recs })} canRecommend={false} onSelect={() => {}} onRecommend={() => {}} />);
    expect(screen.getByRole('button', { name: /Cave Story\+, por usuário removido/ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Capa gerada para Cave Story+' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recomendar' })).toBeNull();
  });

  it('abre a recomendação clicada', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Board panel={makePanel({ recommendations: recs })} canRecommend={false} onSelect={onSelect} onRecommend={() => {}} />);
    await user.click(screen.getByRole('button', { name: /Outer Wilds/ }));
    expect(onSelect).toHaveBeenCalledWith(recs[0]);
    expect(screen.getByText('Comentários:')).toBeInTheDocument();
  });
});
