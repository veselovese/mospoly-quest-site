// Все существительные мужского рода, чтобы сочетания согласовывались.
const ADJECTIVES = [
  'Неопознанный', 'Загадочный', 'Любопытный', 'Отважный', 'Находчивый', 'Зоркий',
  'Ловкий', 'Смелый', 'Быстрый', 'Мудрый', 'Весёлый', 'Добрый',
  'Тихий', 'Яркий', 'Звёздный', 'Космический', 'Солнечный', 'Лунный',
  'Снежный', 'Лесной', 'Степной', 'Удачливый', 'Дружелюбный', 'Неуловимый',
];
const ANIMALS = [
  'Верблюд', 'Манул', 'Тигр', 'Лев', 'Барс', 'Волк',
  'Лис', 'Енот', 'Бобр', 'Барсук', 'Ёж', 'Заяц',
  'Медведь', 'Пингвин', 'Пеликан', 'Фламинго', 'Сокол', 'Филин',
  'Олень', 'Лось', 'Бизон', 'Як', 'Лемур', 'Капуцин',
];

export const NICKNAME_COUNT = ADJECTIVES.length * ANIMALS.length;

// Все сочетания выбираются случайно. При повторной регистрации можно исключить
// уже отклонённые сервером варианты, чтобы не отправлять их повторно.
function randomIndex(max) {
  const bytes = new Uint32Array(1);
  const random = globalThis.crypto?.getRandomValues
    ? globalThis.crypto.getRandomValues(bytes)[0] / 2 ** 32
    : Math.random();
  return Math.floor(random * max);
}

function nicknameKey(nickname) {
  return `${nickname?.firstName ?? ''}\u0000${nickname?.lastName ?? ''}`;
}

export function generateNickname(previous, excluded = []) {
  const excludedKeys = new Set(excluded.map(nicknameKey));
  if (previous) excludedKeys.add(nicknameKey(previous));

  const available = [];
  for (let index = 0; index < NICKNAME_COUNT; index += 1) {
    const nickname = {
      firstName: ADJECTIVES[Math.floor(index / ANIMALS.length)],
      lastName: ANIMALS[index % ANIMALS.length],
    };
    if (!excludedKeys.has(nicknameKey(nickname))) available.push(nickname);
  }

  if (available.length === 0) return null;
  return available[randomIndex(available.length)];
}

export class NoAvailableNicknamesError extends Error {
  constructor() {
    super('В этом мероприятии закончились свободные анонимные ники. Введите имя и фамилию.');
    this.name = 'NoAvailableNicknamesError';
  }
}

// Повторяет регистрацию только при специальном конфликте занятого автосгенерированного ника.
// Каждый вариант пробуется не более одного раза; числовые суффиксы не добавляются.
export async function registerWithUniqueNickname(initialNickname, register) {
  const attempted = [];
  let candidate = initialNickname;

  while (candidate && attempted.length < NICKNAME_COUNT) {
    attempted.push(candidate);
    try {
      return await register(candidate);
    } catch (error) {
      if (error?.status !== 409 || error?.data?.code !== 'nickname_taken') throw error;
      candidate = generateNickname(null, attempted);
    }
  }

  throw new NoAvailableNicknamesError();
}
